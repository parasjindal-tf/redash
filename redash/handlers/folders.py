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

        for model in (models.Query, models.Dashboard):
            model.query.filter(model.folder_id == folder.id).update({"folder_id": None}, synchronize_session="fetch")

        models.db.session.delete(folder)
        models.db.session.commit()

        self.record_event({"action": "delete", "object_id": folder_id, "object_type": "folder"})


class FolderItemsResource(BaseResource):
    @require_admin
    def post(self):
        """
        Moves queries and dashboards into a folder.

        :<json number folder_id: Destination folder ID (null takes the items out of any folder)
        :<json array query_ids: IDs of queries to move
        :<json array dashboard_ids: IDs of dashboards to move
        """
        req = request.get_json(True)
        require_fields(req, ("folder_id",))

        folder = get_parent_folder(req["folder_id"], self.current_org)
        folder_id = folder.id if folder else None
        query_ids = req.get("query_ids", [])
        dashboard_ids = req.get("dashboard_ids", [])

        # Bulk updates, so moving doesn't bump the items' versions and clash with someone editing them.
        for model, ids in ((models.Query, query_ids), (models.Dashboard, dashboard_ids)):
            if ids:
                model.query.filter(model.id.in_(ids), model.org == self.current_org).update(
                    {"folder_id": folder_id}, synchronize_session="fetch"
                )
        models.db.session.commit()

        self.record_event(
            {
                "action": "move_items",
                "object_id": folder_id,
                "object_type": "folder",
                "query_ids": query_ids,
                "dashboard_ids": dashboard_ids,
            }
        )

        return {"folder_id": folder_id, "query_ids": query_ids, "dashboard_ids": dashboard_ids}
