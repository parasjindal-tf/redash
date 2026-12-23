from flask import request
from flask_restful import abort

from redash import models
from redash.handlers.base import BaseResource, get_object_or_404, require_fields
from redash.permissions import require_access, require_admin, view_only


def get_parent_folder(parent_id, org):
    if parent_id is None:
        return None
    return get_object_or_404(models.Folder.get_by_id_and_org, parent_id, org)


def require_valid_name(name, parent, org, folder=None):
    name = (name or "").strip()
    if not name:
        abort(400, message="Folder name can't be empty.")
    if len(name) > 255:
        abort(400, message="Folder name is too long.")

    siblings = parent.children() if parent else models.Folder.top_level(org)
    if any(sibling.name.lower() == name.lower() and sibling.id != getattr(folder, "id", None) for sibling in siblings):
        abort(400, message="A folder with this name already exists here.")

    return name


def serialize_folder(folder, user, visible_ids=None, folders_by_id=None, is_admin=None):
    if is_admin is None:
        is_admin = user.has_permission("admin")
    return folder.to_dict(visible_ids=visible_ids, with_groups=is_admin, folders_by_id=folders_by_id)


class FolderListResource(BaseResource):
    def get(self):
        """
        Lists the folders the current user can open, ordered so parents come before children.

        Each folder has a `display_parent_id`: its nearest ancestor the user can open, used to build the tree.
        """
        visible_ids = models.Folder.visible_ids(self.current_user.group_ids)
        folders = models.Folder.all(self.current_org)
        if visible_ids is not None:
            visible_ids = set(visible_ids)
            folders = folders.filter(models.Folder.id.in_(visible_ids))

        folders = folders.all()
        folders_by_id = {folder.id: folder for folder in folders}
        is_admin = self.current_user.has_permission("admin")

        self.record_event({"action": "list", "object_type": "folder"})

        return [
            serialize_folder(folder, self.current_user, visible_ids, folders_by_id, is_admin) for folder in folders
        ]

    @require_admin
    def post(self):
        """
        Creates a folder.

        :<json string name: Folder name
        :<json number parent_id: Parent folder ID (leave out for a top-level folder)
        """
        req = request.get_json(True)
        require_fields(req, ("name",))

        parent = get_parent_folder(req.get("parent_id"), self.current_org)
        name = require_valid_name(req["name"], parent, self.current_org)

        folder = models.Folder.create(name=name, parent=parent, org=self.current_org, user=self.current_user)
        models.db.session.commit()

        self.record_event({"action": "create", "object_id": folder.id, "object_type": "folder"})

        return serialize_folder(folder, self.current_user)


class FolderResource(BaseResource):
    def get(self, folder_id):
        folder = get_object_or_404(models.Folder.get_by_id_and_org, folder_id, self.current_org)
        require_access(folder, self.current_user, view_only)

        visible_ids = models.Folder.visible_ids(self.current_user.group_ids)

        self.record_event({"action": "view", "object_id": folder.id, "object_type": "folder"})

        return serialize_folder(folder, self.current_user, visible_ids)

    @require_admin
    def post(self, folder_id):
        """
        Renames and/or moves a folder.

        :<json string name: New folder name
        :<json number parent_id: New parent folder ID (null for top level)
        """
        folder = get_object_or_404(models.Folder.get_by_id_and_org, folder_id, self.current_org)
        req = request.get_json(True)

        if "parent_id" in req:
            parent = get_parent_folder(req["parent_id"], self.current_org)
            if parent and parent.path.startswith(folder.path):
                abort(400, message="A folder can't be moved into itself or one of its sub-folders.")
        else:
            parent = get_parent_folder(folder.parent_id, self.current_org)

        name = require_valid_name(req.get("name", folder.name), parent, self.current_org, folder)
        folder.name = name

        if "parent_id" in req and req["parent_id"] != folder.parent_id:
            folder.move_to(parent)
            self.record_event({"action": "move", "object_id": folder.id, "object_type": "folder"})

        models.db.session.commit()

        self.record_event({"action": "edit", "object_id": folder.id, "object_type": "folder"})

        return serialize_folder(models.Folder.get_by_id_and_org(folder_id, self.current_org), self.current_user)

    @require_admin
    def delete(self, folder_id):
        """
        Deletes an empty folder. Archived queries and dashboards don't count, and are taken out of the folder.
        """
        folder = get_object_or_404(models.Folder.get_by_id_and_org, folder_id, self.current_org)

        if not folder.is_empty():
            abort(400, message="Only empty folders can be deleted.")

        # The cascade also removes its link rows, which can only point at archived items.
        models.db.session.delete(folder)
        models.db.session.commit()

        self.record_event({"action": "delete", "object_id": folder_id, "object_type": "folder"})


def requested_item_ids(req, model, org):
    """The ids of the org's queries or dashboards listed in a request body."""
    key = "query_ids" if model is models.Query else "dashboard_ids"
    ids = req.get(key) or []
    if not ids:
        return []
    return [item_id for (item_id,) in models.db.session.query(model.id).filter(model.id.in_(ids), model.org == org)]


# Link rows are written directly, so changing an item's folders doesn't bump its version and clash with
# someone editing it.
LINKS = ((models.Query, models.QueryFolder, "query_id"), (models.Dashboard, models.DashboardFolder, "dashboard_id"))


class FolderItemsResource(BaseResource):
    @require_admin
    def post(self, folder_id):
        """
        Adds queries and dashboards to a folder. Items already in it are skipped, and their other folders are kept.

        :<json array query_ids: IDs of queries to add
        :<json array dashboard_ids: IDs of dashboards to add
        """
        folder = get_object_or_404(models.Folder.get_by_id_and_org, folder_id, self.current_org)
        req = request.get_json(True)

        added = {}
        for model, link, item_column in LINKS:
            ids = requested_item_ids(req, model, self.current_org)
            existing = {
                item_id
                for (item_id,) in models.db.session.query(getattr(link, item_column)).filter(
                    link.folder_id == folder.id, getattr(link, item_column).in_(ids)
                )
            }
            added[item_column] = [item_id for item_id in ids if item_id not in existing]
            for item_id in added[item_column]:
                models.db.session.add(link(folder_id=folder.id, **{item_column: item_id}))
        models.db.session.commit()

        self.record_event(
            {
                "action": "add_items",
                "object_id": folder.id,
                "object_type": "folder",
                "query_ids": added["query_id"],
                "dashboard_ids": added["dashboard_id"],
            }
        )

        return {"folder_id": folder.id, "query_ids": added["query_id"], "dashboard_ids": added["dashboard_id"]}

    @require_admin
    def delete(self, folder_id):
        """
        Removes queries and dashboards from this folder only. They stay in their other folders.

        :<json array query_ids: IDs of queries to remove
        :<json array dashboard_ids: IDs of dashboards to remove
        """
        folder = get_object_or_404(models.Folder.get_by_id_and_org, folder_id, self.current_org)
        req = request.get_json(True)

        removed = {}
        for model, link, item_column in LINKS:
            removed[item_column] = requested_item_ids(req, model, self.current_org)
            if removed[item_column]:
                link.query.filter(
                    link.folder_id == folder.id, getattr(link, item_column).in_(removed[item_column])
                ).delete(synchronize_session=False)
        models.db.session.commit()

        self.record_event(
            {
                "action": "remove_items",
                "object_id": folder.id,
                "object_type": "folder",
                "query_ids": removed["query_id"],
                "dashboard_ids": removed["dashboard_id"],
            }
        )

        return {"folder_id": folder.id, "query_ids": removed["query_id"], "dashboard_ids": removed["dashboard_id"]}


class ItemFoldersResource(BaseResource):
    model = None

    @require_admin
    def post(self, item_id):
        """
        Puts a query or dashboard in exactly these folders (Manage Folders). An empty list takes it out of every folder.

        :<json array folder_ids: IDs of the folders
        """
        item = get_object_or_404(self.model.get_by_id_and_org, item_id, self.current_org)
        req = request.get_json(True)
        require_fields(req, ("folder_ids",))

        folder_ids = set(req["folder_ids"] or [])
        folders = models.Folder.query.filter(
            models.Folder.id.in_(folder_ids), models.Folder.org == self.current_org
        ).all()
        if len(folders) != len(folder_ids):
            abort(404, message="Folder not found.")

        item.set_folders(folders)
        models.db.session.commit()

        object_type = "query" if self.model is models.Query else "dashboard"
        self.record_event(
            {
                "action": "set_folders",
                "object_id": item.id,
                "object_type": object_type,
                "folder_ids": item.folder_ids,
            }
        )

        return {"id": item.id, "folder_ids": item.folder_ids}


class QueryFoldersResource(ItemFoldersResource):
    model = models.Query


class DashboardFoldersResource(ItemFoldersResource):
    model = models.Dashboard
