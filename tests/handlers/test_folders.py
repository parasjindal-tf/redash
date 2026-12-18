from redash.models import Dashboard, DataSourceGroup, Folder, Group, Query, db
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
        self.factory.create_query(folders=[folder])
        response = self.make_request("delete", "/api/folders/{}".format(folder.id), user=self.admin)
        self.assertEqual(response.status_code, 400)

    def test_delete_takes_archived_items_out_and_keeps_their_other_folders(self):
        folder = self.factory.create_folder(name="A")
        other = self.factory.create_folder(name="B")
        folder_id, other_id = folder.id, other.id
        query = self.factory.create_query(folders=[folder, other], is_archived=True)
        query_id = query.id

        response = self.make_request("delete", "/api/folders/{}".format(folder_id), user=self.admin)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(Folder.query.get(folder_id))
        self.assertEqual(Query.query.get(query_id).folder_ids, [other_id])


class TestFolderItemsResource(FolderTestCase):
    def test_add_items_keeps_their_other_folders(self):
        folder = self.factory.create_folder(name="A")
        other = self.factory.create_folder(name="B")
        query = self.factory.create_query(folders=[other])
        dashboard = self.factory.create_dashboard()
        query_id, dashboard_id, folder_id, other_id = query.id, dashboard.id, folder.id, other.id

        response = self.make_request(
            "post",
            "/api/folders/{}/items".format(folder_id),
            user=self.admin,
            data={"query_ids": [query_id], "dashboard_ids": [dashboard_id]},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Query.query.get(query_id).folder_ids, [other_id, folder_id])
        self.assertEqual(Dashboard.query.get(dashboard_id).folder_ids, [folder_id])

    def test_adding_an_item_already_in_the_folder_is_skipped(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query(folders=[folder])
        query_id, folder_id = query.id, folder.id

        response = self.make_request(
            "post", "/api/folders/{}/items".format(folder_id), user=self.admin, data={"query_ids": [query_id]}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["query_ids"], [])
        self.assertEqual(Query.query.get(query_id).folder_ids, [folder_id])

    def test_remove_items_from_one_folder_only(self):
        folder = self.factory.create_folder(name="A")
        other = self.factory.create_folder(name="B")
        dashboard = self.factory.create_dashboard(folders=[folder, other])
        dashboard_id, other_id = dashboard.id, other.id

        response = self.make_request(
            "delete",
            "/api/folders/{}/items".format(folder.id),
            user=self.admin,
            data={"dashboard_ids": [dashboard_id]},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Dashboard.query.get(dashboard_id).folder_ids, [other_id])

    def test_items_endpoints_require_admin(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query(user=self.other_user)
        path = "/api/folders/{}/items".format(folder.id)
        for method in ("post", "delete"):
            response = self.make_request(method, path, user=self.other_user, data={"query_ids": [query.id]})
            self.assertEqual(response.status_code, 403)


class TestItemFoldersResource(FolderTestCase):
    def test_replace_an_items_folders(self):
        a = self.factory.create_folder(name="A")
        b = self.factory.create_folder(name="B")
        c = self.factory.create_folder(name="C")
        query = self.factory.create_query(folders=[a, b])
        query_id, b_id, c_id = query.id, b.id, c.id

        response = self.make_request(
            "post", "/api/queries/{}/folders".format(query_id), user=self.admin, data={"folder_ids": [b_id, c_id]}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Query.query.get(query_id).folder_ids, [b_id, c_id])

        response = self.make_request(
            "post", "/api/queries/{}/folders".format(query_id), user=self.admin, data={"folder_ids": []}
        )
        self.assertEqual(Query.query.get(query_id).folder_ids, [])

    def test_unknown_folder_is_rejected(self):
        dashboard = self.factory.create_dashboard()
        response = self.make_request(
            "post", "/api/dashboards/{}/folders".format(dashboard.id), user=self.admin, data={"folder_ids": [999]}
        )
        self.assertEqual(response.status_code, 404)

    def test_requires_admin(self):
        folder = self.factory.create_folder()
        dashboard = self.factory.create_dashboard(user=self.other_user)
        response = self.make_request(
            "post",
            "/api/dashboards/{}/folders".format(dashboard.id),
            user=self.other_user,
            data={"folder_ids": [folder.id]},
        )
        self.assertEqual(response.status_code, 403)

    def test_query_update_cant_change_folders(self):
        folder = self.factory.create_folder()
        query = self.factory.create_query(user=self.other_user)
        query_id = query.id
        self.make_request(
            "post", "/api/queries/{}".format(query_id), user=self.other_user, data={"folder_ids": [folder.id]}
        )
        self.assertEqual(Query.query.get(query_id).folder_ids, [])

    def test_fork_copies_every_folder(self):
        a = self.factory.create_folder(name="A")
        b = self.factory.create_folder(name="B")
        query = self.factory.create_query(folders=[a, b], user=self.admin)

        response = self.make_request("post", "/api/queries/{}/fork".format(query.id), user=self.admin)

        self.assertEqual(Query.query.get(response.json["id"]).folder_ids, [a.id, b.id])


class TestOpeningItems(FolderTestCase):
    def view(self, kind, item, user, folder=None):
        data = {"folder_id": folder.id} if folder else None
        return self.make_request("post", "/api/{}/{}/view".format(kind, item.id), user=user, data=data)

    def test_get_is_admin_only(self):
        query = self.factory.create_query()
        dashboard = self.factory.create_dashboard()

        for path in ("/api/queries/{}".format(query.id), "/api/dashboards/{}".format(dashboard.id)):
            self.assertEqual(self.make_request("get", path, user=self.other_user).status_code, 403)
            self.assertEqual(self.make_request("get", path, user=self.admin).status_code, 200)

    def test_query_get_allows_query_api_key(self):
        query = self.factory.create_query()
        response = self.make_request("get", "/api/queries/{}?api_key={}".format(query.id, query.api_key), user=False)
        self.assertEqual(response.status_code, 200)

    def test_admin_opens_anything(self):
        folder = self.factory.create_folder(groups=[self.finance])
        dashboard = self.factory.create_dashboard(folders=[folder])
        self.assertEqual(self.view("dashboards", dashboard, self.admin).status_code, 200)

    def test_item_in_no_folder_opens_for_everyone(self):
        dashboard = self.factory.create_dashboard()
        self.assertEqual(self.view("dashboards", dashboard, self.other_user).status_code, 200)

    def test_opened_from_a_folder_it_is_in(self):
        folder = self.factory.create_folder(groups=[self.finance])
        dashboard = self.factory.create_dashboard(folders=[folder])
        self.assertEqual(self.view("dashboards", dashboard, self.finance_user, folder).status_code, 200)

    def test_folder_it_isnt_in_falls_back_to_the_full_check(self):
        open_folder = self.factory.create_folder(name="Open", groups=[self.finance])
        hidden = self.factory.create_folder(name="Hidden", groups=[self.factory.create_group(name="HR")])
        visible_dashboard = self.factory.create_dashboard(folders=[hidden, open_folder])
        hidden_dashboard = self.factory.create_dashboard(folders=[hidden])

        self.assertEqual(self.view("dashboards", visible_dashboard, self.finance_user, hidden).status_code, 200)
        self.assertEqual(self.view("dashboards", hidden_dashboard, self.finance_user, open_folder).status_code, 403)

    def test_full_check_any_one_folder_is_enough(self):
        open_folder = self.factory.create_folder(name="Open", groups=[self.finance])
        hidden = self.factory.create_folder(name="Hidden", groups=[self.factory.create_group(name="HR")])
        dashboard = self.factory.create_dashboard(folders=[hidden, open_folder])
        query = self.factory.create_query(folders=[hidden])

        self.assertEqual(self.view("dashboards", dashboard, self.finance_user).status_code, 200)
        self.assertEqual(self.view("dashboards", dashboard, self.other_user).status_code, 403)
        self.assertEqual(self.view("queries", query, self.finance_user).status_code, 403)

    def test_inherited_folder_groups(self):
        parent = self.factory.create_folder(name="Finance", groups=[self.finance])
        child = self.factory.create_folder(name="Reports", parent=parent)
        query = self.factory.create_query(folders=[child])

        self.assertEqual(self.view("queries", query, self.finance_user).status_code, 200)
        self.assertEqual(self.view("queries", query, self.other_user).status_code, 403)

    def test_creator_opens_own_item_in_hidden_folder(self):
        folder = self.factory.create_folder(groups=[self.finance])
        query = self.factory.create_query(folders=[folder], user=self.other_user)
        self.assertEqual(self.view("queries", query, self.other_user).status_code, 200)

    def test_query_still_needs_data_source_access(self):
        # HR can open the folder, but isn't in the default group that has the data source.
        hr = self.factory.create_group(name="HR")
        db.session.flush()
        hr_user = self.factory.create_user(group_ids=[hr.id])
        folder = self.factory.create_folder(groups=[hr])
        query = self.factory.create_query(folders=[folder])

        self.assertEqual(self.view("queries", query, hr_user, folder).status_code, 403)

    def test_view_returns_visible_folder_ids(self):
        open_folder = self.factory.create_folder(name="Open", groups=[self.finance])
        hidden = self.factory.create_folder(name="Hidden", groups=[self.factory.create_group(name="HR")])
        dashboard = self.factory.create_dashboard(folders=[hidden, open_folder])

        response = self.view("dashboards", dashboard, self.finance_user, open_folder)

        self.assertEqual(response.json["folder_ids"], [open_folder.id])

    def test_chart_from_hidden_folder_still_shows_on_visible_dashboard(self):
        folder = self.factory.create_folder(groups=[self.finance])
        widget = self.factory.create_widget()
        widget.visualization.query_rel.set_folders([folder])
        db.session.commit()

        response = self.view("dashboards", widget.dashboard, self.factory.user)

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("restricted", response.json["widgets"][0])

    def test_referenced_pre_processors_come_with_the_dashboard(self):
        referenced = self.factory.create_visualization(options={"preProcessorCode": "function preprocess(d) {}"})
        visualization = self.factory.create_visualization(
            options={
                "referencedQueries": [
                    {"alias": "a", "queryId": referenced.query_rel.id, "visualizationId": referenced.id}
                ]
            }
        )
        widget = self.factory.create_widget(visualization=visualization)

        response = self.view("dashboards", widget.dashboard, self.other_user)

        self.assertEqual(
            response.json["widgets"][0]["visualization"]["referenced_pre_processors"],
            {str(referenced.id): "function preprocess(d) {}"},
        )

    def test_lists_filter_by_folder(self):
        folder = self.factory.create_folder()
        other = self.factory.create_folder(name="Other")
        in_folder = self.factory.create_query(folders=[other, folder])
        self.factory.create_query()

        response = self.make_request("get", "/api/queries?folder={}".format(folder.id), user=self.admin)

        self.assertEqual([q["id"] for q in response.json["results"]], [in_folder.id])
        self.assertEqual(response.json["results"][0]["folder_ids"], [other.id, folder.id])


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

        response = self.make_request("post", "/api/queries/{}/view".format(query.id), user=self.user)

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("query", response.json)

        response = self.make_request("post", "/api/queries/{}/view".format(query.id), user=self.factory.user)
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
