from redash.models import DataSourceGroup, Folder, Group, Query, db
from tests import BaseTestCase


class FolderTestCase(BaseTestCase):
    def setUp(self):
        super().setUp()
        self.admin = self.factory.create_admin()
        self.finance = self.factory.create_group(name="Finance")
        db.session.flush()
        self.finance_user = self.factory.create_user(group_ids=[self.factory.default_group.id, self.finance.id])
        self.other_user = self.factory.create_user()


class TestFolderListResource(FolderTestCase):
    def test_create_requires_admin(self):
        response = self.make_request("post", "/api/folders", user=self.other_user, data={"name": "Finance"})
        self.assertEqual(response.status_code, 403)

    def test_create_top_level_and_sub_folder(self):
        response = self.make_request("post", "/api/folders", user=self.admin, data={"name": "Finance"})
        self.assertEqual(response.status_code, 200)
        parent_id = response.json["id"]
        self.assertEqual(response.json["path"], "/{}/".format(parent_id))

        response = self.make_request(
            "post", "/api/folders", user=self.admin, data={"name": "Reports", "parent_id": parent_id}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["parent_id"], parent_id)
        self.assertEqual(response.json["ancestors"][0]["name"], "Finance")

    def test_create_rejects_duplicate_name_in_same_parent(self):
        self.factory.create_folder(name="Finance")
        response = self.make_request("post", "/api/folders", user=self.admin, data={"name": "finance"})
        self.assertEqual(response.status_code, 400)

    def test_create_rejects_empty_name(self):
        response = self.make_request("post", "/api/folders", user=self.admin, data={"name": "  "})
        self.assertEqual(response.status_code, 400)

    def test_list_shows_only_visible_folders(self):
        visible = self.factory.create_folder(name="Finance", groups=[self.finance])
        hidden = self.factory.create_folder(name="Secret")

        response = self.make_request("get", "/api/folders", user=self.finance_user)

        ids = [f["id"] for f in response.json]
        self.assertIn(visible.id, ids)
        self.assertNotIn(hidden.id, ids)
        self.assertNotIn("groups", response.json[0])

    def test_list_moves_sub_folder_of_hidden_parent_to_top_level(self):
        parent = self.factory.create_folder(name="Finance")
        child = self.factory.create_folder(name="Salaries", parent=parent, groups=[self.finance])

        response = self.make_request("get", "/api/folders", user=self.finance_user)

        self.assertEqual(len(response.json), 1)
        self.assertEqual(response.json[0]["id"], child.id)
        self.assertIsNone(response.json[0]["display_parent_id"])
        self.assertEqual(response.json[0]["ancestors"], [])

    def test_admin_sees_all_folders_with_groups(self):
        self.factory.create_folder(name="Finance", groups=[self.finance])
        self.factory.create_folder(name="Secret")

        response = self.make_request("get", "/api/folders", user=self.admin)

        self.assertEqual(len(response.json), 2)
        self.assertEqual(response.json[0]["groups"], [{"id": self.finance.id, "name": "Finance"}])


class TestFolderResource(FolderTestCase):
    def test_get_hidden_folder_is_forbidden(self):
        folder = self.factory.create_folder()
        response = self.make_request("get", "/api/folders/{}".format(folder.id), user=self.finance_user)
        self.assertEqual(response.status_code, 403)

    def test_get_visible_folder(self):
        folder = self.factory.create_folder(groups=[self.finance])
        response = self.make_request("get", "/api/folders/{}".format(folder.id), user=self.finance_user)
        self.assertEqual(response.status_code, 200)

    def test_rename(self):
        folder = self.factory.create_folder(name="Old")
        response = self.make_request(
            "post", "/api/folders/{}".format(folder.id), user=self.admin, data={"name": "New"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Folder.query.get(folder.id).name, "New")

    def test_rename_requires_admin(self):
        folder = self.factory.create_folder(groups=[self.finance])
        response = self.make_request(
            "post", "/api/folders/{}".format(folder.id), user=self.finance_user, data={"name": "New"}
        )
        self.assertEqual(response.status_code, 403)

    def test_move_with_sub_folders(self):
        a = self.factory.create_folder(name="A")
        b = self.factory.create_folder(name="B")
        child = self.factory.create_folder(name="Child", parent=a)
        grandchild = self.factory.create_folder(name="Grandchild", parent=child)
        child_id, grandchild_id = child.id, grandchild.id

        response = self.make_request(
            "post", "/api/folders/{}".format(child_id), user=self.admin, data={"parent_id": b.id}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["parent_id"], b.id)
        self.assertEqual(Folder.query.get(grandchild_id).path, "/{}/{}/{}/".format(b.id, child_id, grandchild_id))

    def test_move_into_own_sub_folder_is_rejected(self):
        parent = self.factory.create_folder()
        child = self.factory.create_folder(parent=parent)
        response = self.make_request(
            "post", "/api/folders/{}".format(parent.id), user=self.admin, data={"parent_id": child.id}
        )
        self.assertEqual(response.status_code, 400)

    def test_delete_non_empty_folder_is_rejected(self):
        folder = self.factory.create_folder()
        self.factory.create_query(folder_id=folder.id)
        response = self.make_request("delete", "/api/folders/{}".format(folder.id), user=self.admin)
        self.assertEqual(response.status_code, 400)

    def test_delete_takes_archived_items_out_of_the_folder(self):
        folder = self.factory.create_folder()
        folder_id = folder.id
        query = self.factory.create_query(folder_id=folder_id, is_archived=True)
        query_id = query.id

        response = self.make_request("delete", "/api/folders/{}".format(folder_id), user=self.admin)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(Folder.query.get(folder_id))
        self.assertIsNone(Query.query.get(query_id).folder_id)


class TestFolderItemsResource(FolderTestCase):
    def test_move_items_into_folder_and_out_again(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query()
        dashboard = self.factory.create_dashboard()
        query_id, dashboard_id = query.id, dashboard.id

        response = self.make_request(
            "post",
            "/api/folders/items",
            user=self.admin,
            data={"folder_id": folder.id, "query_ids": [query_id], "dashboard_ids": [dashboard_id]},
        )
        self.assertEqual(response.status_code, 200)
        db.session.refresh(query)
        db.session.refresh(dashboard)
        self.assertEqual(query.folder_id, folder.id)
        self.assertEqual(dashboard.folder_id, folder.id)

        response = self.make_request(
            "post", "/api/folders/items", user=self.admin, data={"folder_id": None, "query_ids": [query_id]}
        )
        self.assertEqual(response.status_code, 200)
        db.session.refresh(query)
        self.assertIsNone(query.folder_id)

    def test_move_items_requires_admin(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query(user=self.other_user)
        response = self.make_request(
            "post",
            "/api/folders/items",
            user=self.other_user,
            data={"folder_id": folder.id, "query_ids": [query.id]},
        )
        self.assertEqual(response.status_code, 403)

    def test_query_update_cant_change_folder(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query(user=self.other_user)
        query_id = query.id
        self.make_request(
            "post", "/api/queries/{}".format(query_id), user=self.other_user, data={"folder_id": folder.id}
        )
        self.assertIsNone(Query.query.get(query_id).folder_id)


class TestItemsInFolders(FolderTestCase):
    def test_query_in_hidden_folder_is_forbidden(self):
        folder = self.factory.create_folder(groups=[self.finance])
        query = self.factory.create_query(folder_id=folder.id)

        response = self.make_request("get", "/api/queries/{}".format(query.id), user=self.other_user)
        self.assertEqual(response.status_code, 403)

        response = self.make_request("get", "/api/queries/{}".format(query.id), user=self.finance_user)
        self.assertEqual(response.status_code, 200)

    def test_creator_can_open_own_query_in_hidden_folder(self):
        folder = self.factory.create_folder(groups=[self.finance])
        query = self.factory.create_query(folder_id=folder.id, user=self.other_user)

        response = self.make_request("get", "/api/queries/{}".format(query.id), user=self.other_user)
        self.assertEqual(response.status_code, 200)

    def test_dashboard_in_hidden_folder_is_forbidden(self):
        folder = self.factory.create_folder(groups=[self.finance])
        dashboard = self.factory.create_dashboard(folder_id=folder.id)

        response = self.make_request("get", "/api/dashboards/{}".format(dashboard.id), user=self.other_user)
        self.assertEqual(response.status_code, 403)

    def test_chart_from_hidden_folder_still_shows_on_visible_dashboard(self):
        folder = self.factory.create_folder(groups=[self.finance])
        widget = self.factory.create_widget()
        widget.visualization.query_rel.folder_id = folder.id
        db.session.commit()

        response = self.make_request("get", "/api/dashboards/{}".format(widget.dashboard.id), user=self.factory.user)

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("restricted", response.json["widgets"][0])

    def test_lists_filter_by_folder(self):
        folder = self.factory.create_folder()
        in_folder = self.factory.create_query(folder_id=folder.id)
        self.factory.create_query()

        response = self.make_request("get", "/api/queries?folder={}".format(folder.id), user=self.admin)

        self.assertEqual([q["id"] for q in response.json["results"]], [in_folder.id])
        self.assertEqual(response.json["results"][0]["folder_id"], folder.id)


class TestGroupFolders(FolderTestCase):
    def test_add_list_and_remove(self):
        folder = self.factory.create_folder()
        path = "/api/groups/{}/folders".format(self.finance.id)

        response = self.make_request("post", path, user=self.admin, data={"folder_id": folder.id})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Folder.query.get(folder.id).groups, {self.finance.id: True})

        response = self.make_request("get", path, user=self.admin)
        self.assertEqual([f["id"] for f in response.json], [folder.id])

        response = self.make_request("delete", "{}/{}".format(path, folder.id), user=self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Folder.query.get(folder.id).groups, {})

    def test_requires_admin(self):
        folder = self.factory.create_folder()
        response = self.make_request(
            "post",
            "/api/groups/{}/folders".format(self.finance.id),
            user=self.finance_user,
            data={"folder_id": folder.id},
        )
        self.assertEqual(response.status_code, 403)


class TestReadOnlyPermissions(BaseTestCase):
    def setUp(self):
        super().setUp()
        self.group = self.factory.create_group(permissions=list(Group.READ_ONLY_PERMISSIONS))
        db.session.add(DataSourceGroup(group=self.group, data_source=self.factory.data_source))
        db.session.flush()
        self.user = self.factory.create_user(group_ids=[self.group.id])

    def test_query_text_is_hidden_without_view_source(self):
        query = self.factory.create_query()

        response = self.make_request("get", "/api/queries/{}".format(query.id), user=self.user)

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("query", response.json)

        response = self.make_request("get", "/api/queries/{}".format(query.id), user=self.factory.user)
        self.assertEqual(response.json["query"], query.query_text)

    def test_archive_query_requires_edit_query(self):
        query = self.factory.create_query(user=self.user)
        response = self.make_request("delete", "/api/queries/{}".format(query.id), user=self.user)
        self.assertEqual(response.status_code, 403)

    def test_share_dashboard_requires_edit_dashboard(self):
        dashboard = self.factory.create_dashboard(user=self.user)
        response = self.make_request("post", "/api/dashboards/{}/share".format(dashboard.id), user=self.user)
        self.assertEqual(response.status_code, 403)

    def test_create_alert_requires_create_alert(self):
        query = self.factory.create_query()
        response = self.make_request(
            "post",
            "/api/alerts",
            user=self.user,
            data={"name": "Alert", "query_id": query.id, "options": {}},
        )
        self.assertEqual(response.status_code, 403)

    def test_create_snippet_requires_create_snippet(self):
        response = self.make_request(
            "post",
            "/api/query_snippets",
            user=self.user,
            data={"trigger": "x", "description": "y", "snippet": "z"},
        )
        self.assertEqual(response.status_code, 403)

    def test_changing_schedule_requires_schedule_query(self):
        group = self.factory.create_group(permissions=["view_query", "edit_query", "execute_query"])
        db.session.add(DataSourceGroup(group=group, data_source=self.factory.data_source))
        db.session.flush()
        user = self.factory.create_user(group_ids=[group.id])
        query = self.factory.create_query(user=user)

        response = self.make_request(
            "post",
            "/api/queries/{}".format(query.id),
            user=user,
            data={"schedule": {"interval": 3600, "time": None, "day_of_week": None, "until": None}},
        )
        self.assertEqual(response.status_code, 403)

        response = self.make_request("post", "/api/queries/{}".format(query.id), user=user, data={"name": "Renamed"})
        self.assertEqual(response.status_code, 200)
