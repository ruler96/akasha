# End-to-end flows: test plan

- [x] Invite, passkey enrollment, dynamic registration, PKCE and the passkey issue a token that calls `status` as owner.
- [x] A fresh connection carries `connection_setup_needed` on every tool result until `set_connection_boxes` answers; a refreshed token stays answered.
- [x] A selection with no restricted box applies at once; a restricted box returns an approval link, shows legal and the slug on the page and becomes visible after the passkey approves.
- [x] An owner connection widening to all gets a page that names restricted boxes and the owner tools.
- [x] `read_source` reads a window of a restricted source as owner all; a limited role gets the same answer as for an unknown id; grouped search lists title, box and position.
- [x] `akasha login` through the browser stores the item under the test service; `whoami`, `export` and `logout` work; the item is gone after logout.
- [x] The marketplace, the manifest, the skills and the session start output are well formed; `claude plugin validate` passes without warnings about the hook command.
