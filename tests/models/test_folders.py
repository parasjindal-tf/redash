from redash.models import Dashboard, Folder, Group, Query, db
from tests import BaseTestCase


class TestFolderPath(BaseTestCase):
    def test_top_level_folder_path_holds_its_own_id(self):
        folder = self.factory.create_folder()
        self.assertEqual(folder.path, "/{}/".format(folder.id))
        self.assertEqual(folder.ancestor_ids, [])
        self.assertIsNone(folder.parent_id)

    def test_sub_folder_path_extends_parent_path(self):
        parent = self.factory.create_folder(name="Finance")
        child = self.factory.create_folder(name="Reports", parent=parent)
        self.assertEqual(child.path, "/{}/{}/".format(parent.id, child.id))
        self.assertEqual(child.ancestor_ids, [parent.id])
        self.assertEqual(child.parent_id, parent.id)

    def test_children_and_descendants(self):
        parent = self.factory.create_folder()
        child = self.factory.create_folder(parent=parent)
        grandchild = self.factory.create_folder(parent=child)

        self.assertEqual([f.id for f in parent.children()], [child.id])
        self.assertCountEqual([f.id for f in parent.descendants()], [child.id, grandchild.id])

    def test_move_to_rewrites_the_whole_subtree(self):
        a = self.factory.create_folder(name="A")
        b = self.factory.create_folder(name="B")
        child = self.factory.create_folder(name="Child", parent=a)
        grandchild = self.factory.create_folder(name="Grandchild", parent=child)
        child_id, grandchild_id = child.id, grandchild.id

        child.move_to(b)
        db.session.commit()

        self.assertEqual(Folder.query.get(child_id).path, "/{}/{}/".format(b.id, child_id))
        self.assertEqual(Folder.query.get(grandchild_id).path, "/{}/{}/{}/".format(b.id, child_id, grandchild_id))

    def test_move_to_top_level(self):
        parent = self.factory.create_folder()
        child = self.factory.create_folder(parent=parent)
        child_id = child.id

        child.move_to(None)
        db.session.commit()

        self.assertEqual(Folder.query.get(child_id).path, "/{}/".format(child_id))


class TestFolderIsEmpty(BaseTestCase):
    def test_new_folder_is_empty(self):
        self.assertTrue(self.factory.create_folder().is_empty())

    def test_sub_folder_makes_it_not_empty(self):
        parent = self.factory.create_folder()
        self.factory.create_folder(parent=parent)
        self.assertFalse(parent.is_empty())

    def test_items_make_it_not_empty(self):
        folder = self.factory.create_folder()
        self.factory.create_dashboard(folders=[folder])
        self.assertFalse(folder.is_empty())

    def test_archived_items_dont_count(self):
        folder = self.factory.create_folder()
        self.factory.create_query(folders=[folder], is_archived=True)
        self.assertTrue(folder.is_empty())


class TestFolderGroups(BaseTestCase):
    def setUp(self):
        super().setUp()
        self.finance = self.factory.create_group(name="Finance")
        self.hr = self.factory.create_group(name="HR")
        db.session.flush()

    def test_sub_folder_inherits_parent_groups(self):
        parent = self.factory.create_folder(groups=[self.finance])
        child = self.factory.create_folder(parent=parent)
        self.assertEqual(child.groups, {self.finance.id: True})

    def test_sub_folder_groups_replace_parent_groups(self):
        parent = self.factory.create_folder(groups=[self.finance])
        child = self.factory.create_folder(parent=parent, groups=[self.hr])
        self.assertEqual(child.groups, {self.hr.id: True})

    def test_folder_without_groups_has_none(self):
        self.assertEqual(self.factory.create_folder().groups, {})

    def test_visible_ids(self):
        parent = self.factory.create_folder(groups=[self.finance])
        inherited = self.factory.create_folder(parent=parent)
        overridden = self.factory.create_folder(parent=parent, groups=[self.hr])
        no_groups = self.factory.create_folder()

        visible = Folder.visible_ids([self.finance.id])

        self.assertCountEqual(visible, [parent.id, inherited.id])
        self.assertNotIn(overridden.id, visible)
        self.assertNotIn(no_groups.id, visible)

    def test_visible_ids_for_admin_groups_is_none(self):
        self.factory.create_folder(groups=[self.finance])
        self.assertIsNone(Folder.visible_ids([self.factory.admin_group.id]))


class TestFolderVisibilityOfItems(BaseTestCase):
    def setUp(self):
        super().setUp()
        self.finance = self.factory.create_group(name="Finance")
        db.session.flush()
        self.folder = self.factory.create_folder(groups=[self.finance])
        self.other_user = self.factory.create_user()

    def test_query_in_hidden_folder_is_excluded(self):
        query = self.factory.create_query(folders=[self.folder], is_draft=False)
        outside = self.factory.create_query(is_draft=False)

        ids = [q.id for q in Query.all_queries(self.other_user.group_ids, self.other_user.id)]

        self.assertIn(outside.id, ids)
        self.assertNotIn(query.id, ids)

    def test_query_visible_to_folder_group(self):
        query = self.factory.create_query(folders=[self.folder], is_draft=False)
        user = self.factory.create_user(group_ids=[self.factory.default_group.id, self.finance.id])

        ids = [q.id for q in Query.all_queries(user.group_ids, user.id)]

        self.assertIn(query.id, ids)

    def test_creator_sees_own_query(self):
        query = self.factory.create_query(folders=[self.folder], user=self.other_user)

        ids = [q.id for q in Query.all_queries(self.other_user.group_ids, self.other_user.id, include_drafts=True)]

        self.assertIn(query.id, ids)

    def test_admin_sees_everything(self):
        query = self.factory.create_query(folders=[self.folder], is_draft=False)
        admin = self.factory.create_admin()

        ids = [q.id for q in Query.all_queries(admin.group_ids, admin.id)]

        self.assertIn(query.id, ids)

    def test_dashboard_in_hidden_folder_is_excluded(self):
        widget = self.factory.create_widget()
        dashboard = widget.dashboard
        dashboard.is_draft = False
        dashboard.set_folders([self.folder])
        db.session.commit()

        ids = [d.id for d in Dashboard.all(self.factory.org, self.other_user.group_ids, self.other_user.id)]
        self.assertNotIn(dashboard.id, ids)

        user = self.factory.create_user(group_ids=[self.factory.default_group.id, self.finance.id])
        ids = [d.id for d in Dashboard.all(self.factory.org, user.group_ids, user.id)]
        self.assertIn(dashboard.id, ids)

    def test_item_in_several_folders_is_visible_when_any_one_is(self):
        hidden = self.factory.create_folder(name="Hidden", groups=[self.factory.create_group(name="HR")])
        both = self.factory.create_query(folders=[hidden, self.folder], is_draft=False)
        only_hidden = self.factory.create_query(folders=[hidden], is_draft=False)
        user = self.factory.create_user(group_ids=[self.factory.default_group.id, self.finance.id])

        ids = [q.id for q in Query.all_queries(user.group_ids, user.id)]

        self.assertEqual(ids.count(both.id), 1)
        self.assertNotIn(only_hidden.id, ids)
        self.assertTrue(both.is_open_to(user.group_ids))
        self.assertFalse(only_hidden.is_open_to(user.group_ids))
        self.assertTrue(only_hidden.is_open_to(user.group_ids, folder_id=hidden.id))

    def test_set_folders(self):
        other = self.factory.create_folder(name="Other")
        query = self.factory.create_query(folders=[self.folder])

        query.set_folders([other, self.folder])
        db.session.commit()
        self.assertEqual(query.folder_ids, [self.folder.id, other.id])

        query.set_folders([])
        db.session.commit()
        self.assertEqual(query.folder_ids, [])

    def test_fork_copies_every_folder(self):
        other = self.factory.create_folder(name="Other")
        query = self.factory.create_query(folders=[self.folder, other])
        dashboard = self.factory.create_dashboard(folders=[self.folder, other])

        forked_query = query.fork(self.factory.user)
        forked_dashboard = dashboard.fork(self.factory.user)
        db.session.commit()

        self.assertEqual(forked_query.folder_ids, [self.folder.id, other.id])
        self.assertEqual(forked_dashboard.folder_ids, [self.folder.id, other.id])


class TestAdminPermissions(BaseTestCase):
    def test_admin_has_every_regular_permission(self):
        group = self.factory.create_group(permissions=["admin"])
        db.session.flush()
        admin = self.factory.create_user(group_ids=[group.id])

        for permission in Group.ALL_PERMISSIONS:
            self.assertTrue(admin.has_permission(permission), permission)
        self.assertFalse(admin.has_permission("super_admin"))

    def test_regular_user_only_has_group_permissions(self):
        group = self.factory.create_group(permissions=Group.READ_ONLY_PERMISSIONS)
        db.session.flush()
        user = self.factory.create_user(group_ids=[group.id])

        self.assertTrue(user.has_permission("view_query"))
        self.assertFalse(user.has_permission("edit_query"))
