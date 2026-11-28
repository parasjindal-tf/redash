Need to make this repo developer friendly. If I am trying to test a particular component, it should be testable independently, and deployment should also happen independently

- Front End
  Independently testable. Dummy data and local service data available to test just client side changes
- Service
  Should be able to test apis independently if required
- DB
  Should be able to view data being stored
- Scripts for migration
  For migrating breaking changes, need to ensure custom data being added is also migrated properly.
- Master pull
  Should minimize merge conflicts.
-
