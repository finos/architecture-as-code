# Changelog

All notable changes to the CALM Hub will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.13.9](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.8...calm-hub-v0.13.9) (2026-12-31)

### 🐛 Bug Fixes

* do not report an admin grant for every user as access ([f13103d](https://github.com/finos/architecture-as-code/commit/f13103d352a7187c39ad64c70d8ac7b7747db076))
* ignore a stored admin grant for every user ([f13103d](https://github.com/finos/architecture-as-code/commit/f13103d352a7187c39ad64c70d8ac7b7747db076))

## [0.13.8](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.7...calm-hub-v0.13.8) (2026-12-30)

### 🐛 Bug Fixes

* do not give an ADR link access to the CALM Hub tab ([c89d487](https://github.com/finos/architecture-as-code/commit/c89d487cf079bff8367cc31faf0dfbcf7b4cde9f))
* log why a version is not served from GitHub ([53be350](https://github.com/finos/architecture-as-code/commit/53be350874fd9ac8e23b8758480b8a995fcfbd0c))
* open the MongoDB port of the compose files only to this computer ([1453eae](https://github.com/finos/architecture-as-code/commit/1453eae96825d24d2a17497d3dd1d6efe0b5ee0c))
* refuse a null schema in a new schema version ([#4388](https://github.com/finos/architecture-as-code/issues/4388)) ([eea4694](https://github.com/finos/architecture-as-code/commit/eea4694012317ee4083fd97bc019db314d780f95)), closes [#4368](https://github.com/finos/architecture-as-code/issues/4368)
* serve only JSON documents as Standards ([#4373](https://github.com/finos/architecture-as-code/issues/4373)) ([75285b6](https://github.com/finos/architecture-as-code/commit/75285b61852c79f590c41f919f33ac843f173dcf))
* serve only versions that are on the configured branch ([53be350](https://github.com/finos/architecture-as-code/commit/53be350874fd9ac8e23b8758480b8a995fcfbd0c))

## [0.13.7](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.6...calm-hub-v0.13.7) (2026-12-29)

### 🐛 Bug Fixes

* **calm-hub:** list only the domains that the caller can read ([e8eb61a](https://github.com/finos/architecture-as-code/commit/e8eb61a13055092231516db57990f2be4bdd2ad3))
* **calm-hub:** refuse a change of ADR status that a web page on another site sends ([4ff3d94](https://github.com/finos/architecture-as-code/commit/4ff3d94a850d32c518c46bb2f50e47d5ad6f4111))

## [0.13.6](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.5...calm-hub-v0.13.6) (2026-12-29)

### 🐛 Bug Fixes

* limit schema version depth so NitriteDB keeps saving ([#4365](https://github.com/finos/architecture-as-code/issues/4365)) ([91006dc](https://github.com/finos/architecture-as-code/commit/91006dc732a61a4f052eac86cbe0cd326af7aac0))
## [0.13.5](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.4...calm-hub-v0.13.5) (2026-12-29)

### 🐛 Bug Fixes

* **calm-hub:** refuse a decorator key that ends in a dot, which could bypass the reserved type check ([c9cc047](https://github.com/finos/architecture-as-code/commit/c9cc04703e46d296abe574ceb0d9fbbd51a541d7))
* **calm-hub:** limit the depth of dotted keys, so that a deep value cannot stop NitriteDB saving later changes ([6ef74a3](https://github.com/finos/architecture-as-code/commit/6ef74a3d944949942b914a2c3ab673fbcc4d1d94))

## [0.13.4](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.3...calm-hub-v0.13.4) (2026-12-29)

### ⚠ Before you upgrade

* Native images now read the settings file of the profile that you set in `QUARKUS_PROFILE`. Before, they ignored it. If you run a native image with one of these profiles, check it before you upgrade. If you want sign-in, also remove `CALM_AUTH_ENABLED=false`. See [Upgrade and Rollback Notes](https://github.com/finos/architecture-as-code/blob/main/docs/docs/calm-hub/developer-guide.md#upgrade-and-rollback-notes).
  * `no-auth` on its own now gives every caller full access. It used to refuse every request.
  * `secure` now needs a certificate and a key, and turns off plain HTTP. CALM Hub does not start without them.
  * `oidc` now needs `CALM_OIDC_ISSUER_URL` and `CALM_OIDC_CLIENT_ID`. CALM Hub does not start without them.

### 🐛 Bug Fixes

* apply the profile chosen at startup in native images ([#4330](https://github.com/finos/architecture-as-code/issues/4330)) ([aef977a](https://github.com/finos/architecture-as-code/commit/aef977ac8bebd507a15d7678292b9bdfe526d4bf))
* let anyone who can write to a namespace read it ([#4320](https://github.com/finos/architecture-as-code/issues/4320)) ([770f93c](https://github.com/finos/architecture-as-code/commit/770f93cc2585c9182f5cad30251c333eb314e037))
* return decorators and documents from native images ([#4333](https://github.com/finos/architecture-as-code/issues/4333)) ([2180c48](https://github.com/finos/architecture-as-code/commit/2180c487ea4827fe589acad4da63cf105af3305a))
## [0.13.3](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.2...calm-hub-v0.13.3) (2026-12-28)

### ⚠ Before you upgrade

* With the `secure` profile, CALM Hub now checks the certificate of the identity provider. If Java does not trust that certificate, for example because a private CA signed it, configure a truststore when you upgrade. The certificate must also be valid for the host name in `quarkus.oidc.auth-server-url`. Otherwise, every request that needs a token fails. See [Secure profile](https://github.com/finos/architecture-as-code/blob/main/calm-hub/README.md#secure-profile).

### 🐛 Bug Fixes

* check the certificate of the identity provider in the secure profile ([4469460](https://github.com/finos/architecture-as-code/commit/4469460891e45134aede0b58a915fb26f8db1dbf))

### 📚 Documentation

* say that Hub checks the certificate of the identity provider ([4469460](https://github.com/finos/architecture-as-code/commit/4469460891e45134aede0b58a915fb26f8db1dbf))
## [0.13.2](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.1...calm-hub-v0.13.2) (2026-12-27)

### 🐛 Bug Fixes

* refuse unknown host names when authentication is off ([cfd3a4d](https://github.com/finos/architecture-as-code/commit/cfd3a4d01321aa7127d516f5220353151e6db6a9))

### 📚 Documentation

* correct the MCP tool names and the auth description ([#4263](https://github.com/finos/architecture-as-code/issues/4263)) ([51415ea](https://github.com/finos/architecture-as-code/commit/51415ea4af95f1d2abafe21f5ed627983f27d2a0))
* describe the host name check ([cfd3a4d](https://github.com/finos/architecture-as-code/commit/cfd3a4d01321aa7127d516f5220353151e6db6a9))
## [0.13.1](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.13.0...calm-hub-v0.13.1) (2026-12-27)

### 🐛 Bug Fixes

* require READ to apply an extension proposal ([e7640a2](https://github.com/finos/architecture-as-code/commit/e7640a295c972a6788a2f14f037787dd22446028))
## [0.13.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.12.0...calm-hub-v0.13.0) (2026-12-26)

### 🚀 Features

* apply chat proposals as snapshot versions ([#4198](https://github.com/finos/architecture-as-code/issues/4198)) ([2a68d41](https://github.com/finos/architecture-as-code/commit/2a68d4194a322506acf7c6d75b8a44a6e832c3e2))
* prefer a saved layout over _layout ([aa76a0f](https://github.com/finos/architecture-as-code/commit/aa76a0fff17c0d9dffe0f56fd6cd1f69f5cf5bc2))
* read node and relationship styles from metadata._style ([dd0c8e4](https://github.com/finos/architecture-as-code/commit/dd0c8e46d81c4e23b3c19321d5439b36ee85acff))

### 🐛 Bug Fixes

* let a proposal add a version to an architecture that has only a numeric id ([#4197](https://github.com/finos/architecture-as-code/issues/4197)) ([38398ec](https://github.com/finos/architecture-as-code/commit/38398ec5101c6741852be560767e097ccdf96339)), closes [#4107](https://github.com/finos/architecture-as-code/issues/4107)
* link only http and https ADR and control URLs ([c544970](https://github.com/finos/architecture-as-code/commit/c54497031927d8eb75c7a6defe217d32135cc3b3))
* link relative ADR and control URLs again ([c544970](https://github.com/finos/architecture-as-code/commit/c54497031927d8eb75c7a6defe217d32135cc3b3))
* list only readable namespaces in the MCP listNamespaces tool ([3de6ed6](https://github.com/finos/architecture-as-code/commit/3de6ed6de67160469029462d8040c6c53ce5b148))
* preserve architecture details for numeric proposal targets ([#4185](https://github.com/finos/architecture-as-code/issues/4185)) ([af31e5f](https://github.com/finos/architecture-as-code/commit/af31e5f8d38945076796e014c01c140e5e830cde))
* resolve OSV advisories published on 2026-12-22 ([#4203](https://github.com/finos/architecture-as-code/issues/4203)) ([139527f](https://github.com/finos/architecture-as-code/commit/139527fd9ddfaba2eccf03819b28d599ab0fdbca))

### 📚 Documentation

* say that the MCP namespace list shows what you can read ([3de6ed6](https://github.com/finos/architecture-as-code/commit/3de6ed6de67160469029462d8040c6c53ce5b148))
## [0.12.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.11.0...calm-hub-v0.12.0) (2026-12-22)

### 🚀 Features

* draw each node type with the same card, icon and colour in the docs and CALM Hub ([#4138](https://github.com/finos/architecture-as-code/issues/4138)) ([687b520](https://github.com/finos/architecture-as-code/commit/687b5205db716d11559db5c885df30c47a0e0267))
* lay out the CALM diagram with the shared layout from calm-diagram ([#4132](https://github.com/finos/architecture-as-code/issues/4132)) ([45cfb2f](https://github.com/finos/architecture-as-code/commit/45cfb2f2f3b450b59c70f2e5000ae297934465e4))
* lay out the docs diagrams with CALM Hub's layout and routing ([#4131](https://github.com/finos/architecture-as-code/issues/4131)) ([8776fd5](https://github.com/finos/architecture-as-code/commit/8776fd5c617f25b0703bdf33f353a4301936a814))
* snap dragged nodes to the grid ([#4114](https://github.com/finos/architecture-as-code/issues/4114)) ([5f2c3dc](https://github.com/finos/architecture-as-code/commit/5f2c3dc36b34e5174b3bd830e968b0a97177eea3))

### 🐛 Bug Fixes

* apply limit and offset in GitHub stores ([#4140](https://github.com/finos/architecture-as-code/issues/4140)) ([f5b2625](https://github.com/finos/architecture-as-code/commit/f5b26256d1b44e2ab3a62570b623b29086ddfc88))
* fix return arrow direction and transition order in flow sequence view ([#4164](https://github.com/finos/architecture-as-code/issues/4164)) ([88617a4](https://github.com/finos/architecture-as-code/commit/88617a4e24f6c4111196197232b508a32d846a3a))
* keep arrows into and out of a node on different sides ([#4115](https://github.com/finos/architecture-as-code/issues/4115)) ([6d5c40c](https://github.com/finos/architecture-as-code/commit/6d5c40c7d7e822a983681837a90f94a9df81af5d))
* lay out the version comparison with the ELK layout of the main diagram ([#4117](https://github.com/finos/architecture-as-code/issues/4117)) ([0e3c1b0](https://github.com/finos/architecture-as-code/commit/0e3c1b0adae4364a5ee4b73fb404805d569f7713)), closes [#4116](https://github.com/finos/architecture-as-code/issues/4116)
* put the starter architecture protocol on an interface ([5d9bc3a](https://github.com/finos/architecture-as-code/commit/5d9bc3a3caf0b154be8705d9f9fa82da3eddf393))
* update vulnerable npm packages in package-lock.json ([#4123](https://github.com/finos/architecture-as-code/issues/4123)) ([ae7fee4](https://github.com/finos/architecture-as-code/commit/ae7fee4ccc39a892fbd19340f2cfc455c34c2411))
* update vulnerable npm packages in package-lock.json ([#4127](https://github.com/finos/architecture-as-code/issues/4127)) ([36a0688](https://github.com/finos/architecture-as-code/commit/36a068891ef1cc69b598102585249d6a975d7050))
* update vulnerable npm packages in package-lock.json ([#4189](https://github.com/finos/architecture-as-code/issues/4189)) ([96ca47e](https://github.com/finos/architecture-as-code/commit/96ca47ef58b41677608c463ffb9d096530e09588))
* upgrade Node.js to 26.15.1 for CVE-2026-143945 ([#4134](https://github.com/finos/architecture-as-code/issues/4134)) ([50df6ac](https://github.com/finos/architecture-as-code/commit/50df6ac89055f3e7c296f92c369940c0129ede88))

### 📚 Documentation

* add ADR 0024, a decorator for the whole target has no applies-to ([#4170](https://github.com/finos/architecture-as-code/issues/4170)) ([a96213f](https://github.com/finos/architecture-as-code/commit/a96213f04af72715da83f8da2215433eaf918efe))
## [0.11.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.10.0...calm-hub-v0.11.0) (2026-12-15)

### 🚀 Features

* accept PowerPoint, Word and Excel files in extension forms ([#4032](https://github.com/finos/architecture-as-code/issues/4032)) ([e8002ac](https://github.com/finos/architecture-as-code/commit/e8002acbdef8673796685c1a95d41ba5e5828a84)), closes [#4021](https://github.com/finos/architecture-as-code/issues/4021)
* add a chat pane beside a resource, with an opening and suggested replies ([#3988](https://github.com/finos/architecture-as-code/issues/3988)) ([a6fd75f](https://github.com/finos/architecture-as-code/commit/a6fd75ff2e2aec6afa56be8d7c75dbb0994ce437)), closes [#3973](https://github.com/finos/architecture-as-code/issues/3973)
* add a wizard extension point for guided multi-step flows ([#3998](https://github.com/finos/architecture-as-code/issues/3998)) ([d2153b8](https://github.com/finos/architecture-as-code/commit/d2153b8e431127c7bef5a830f8e4549a10ff99ea))
* add metadata and archive routes for documents and versions ([#3936](https://github.com/finos/architecture-as-code/issues/3936)) ([3c7098d](https://github.com/finos/architecture-as-code/commit/3c7098d144546c339af5237001717434aa39655a))
* add record screens, reply headings, section blocks and caller permissions ([#3989](https://github.com/finos/architecture-as-code/issues/3989)) ([e2a1a30](https://github.com/finos/architecture-as-code/commit/e2a1a304e40709de66f34327548a5dbe5b9b3d31)), closes [#3975](https://github.com/finos/architecture-as-code/issues/3975)
* archive and unarchive documents and versions ([#3961](https://github.com/finos/architecture-as-code/issues/3961)) ([04356c2](https://github.com/finos/architecture-as-code/commit/04356c23dccd20c469cad7559a4c0801c39d457a))
* attach files to a chat message ([#4057](https://github.com/finos/architecture-as-code/issues/4057)) ([79aed6b](https://github.com/finos/architecture-as-code/commit/79aed6bd2d116aa11b4d2c7d943ba0ac7587ca65)), closes [#4050](https://github.com/finos/architecture-as-code/issues/4050)
* close the gaps in extension forms for editing saved data ([#3996](https://github.com/finos/architecture-as-code/issues/3996)) ([961ba93](https://github.com/finos/architecture-as-code/commit/961ba93747a1f045c963bcb590d507bbbd101fe3)), closes [#3971](https://github.com/finos/architecture-as-code/issues/3971)
* expose who created and updated each version ([#3916](https://github.com/finos/architecture-as-code/issues/3916)) ([5a24b67](https://github.com/finos/architecture-as-code/commit/5a24b67765520608b5c587ffbcf7072d702236b9))
* flag archived entries in lists, version lists and search ([#3957](https://github.com/finos/architecture-as-code/issues/3957)) ([5d48f10](https://github.com/finos/architecture-as-code/commit/5d48f10049f9ea59766d2055c34c142219f5c580))
* fold and open the containers of the native diagram ([#3979](https://github.com/finos/architecture-as-code/issues/3979)) ([d43df43](https://github.com/finos/architecture-as-code/commit/d43df438f3698613e8d20105a8a9b344152dc811))
* lay out the CALM diagram with ELK and route its edges ([#3977](https://github.com/finos/architecture-as-code/issues/3977)) ([f232fad](https://github.com/finos/architecture-as-code/commit/f232fad59978dc94c95852b92326b3c8151a766b))
* leave archived documents and versions out of lists ([#3937](https://github.com/finos/architecture-as-code/issues/3937)) ([8eac6df](https://github.com/finos/architecture-as-code/commit/8eac6df485ec1e52950105e88278c62b9edd4dcf))
* leave archived documents out of search and counts, and report capabilities ([#3942](https://github.com/finos/architecture-as-code/issues/3942)) ([dbcd9d1](https://github.com/finos/architecture-as-code/commit/dbcd9d1ebdedab43e26c89977cc02565fbb052d8))
* leave archived items out of the MCP list and search tools ([#3945](https://github.com/finos/architecture-as-code/issues/3945)) ([9f50e0f](https://github.com/finos/architecture-as-code/commit/9f50e0fbd92532780dd593179dae2d378470b403))
* let a chat entry control its side menu entry ([#4042](https://github.com/finos/architecture-as-code/issues/4042)) ([d8215f1](https://github.com/finos/architecture-as-code/commit/d8215f1e42467d46485c6eb3ebf50033205852a9))
* let a decorator apply to every version of an architecture ([#3967](https://github.com/finos/architecture-as-code/issues/3967)) ([739da75](https://github.com/finos/architecture-as-code/commit/739da755024db82e07d85f63564d27fdbdcd7768)), closes [#3964](https://github.com/finos/architecture-as-code/issues/3964)
* let a screen link name a namespace alone for caller permissions ([#4030](https://github.com/finos/architecture-as-code/issues/4030)) ([46f82ac](https://github.com/finos/architecture-as-code/commit/46f82ac3b4e7c98c034db0155e068547baba99b9))
* let an extension propose a CALM document that the user reviews and saves ([#4060](https://github.com/finos/architecture-as-code/issues/4060)) ([5abe0a6](https://github.com/finos/architecture-as-code/commit/5abe0a65b4be7819992a06864817fca506ac07d5))
* let an extension service hide screens from the menu for each caller ([#4034](https://github.com/finos/architecture-as-code/issues/4034)) ([0493082](https://github.com/finos/architecture-as-code/commit/0493082605b8c5d291b63c7fd38d87ecd3aaae2f)), closes [#4027](https://github.com/finos/architecture-as-code/issues/4027)
* let detail panels and designer tabs use hubData routes ([#3968](https://github.com/finos/architecture-as-code/issues/3968)) ([3d15117](https://github.com/finos/architecture-as-code/commit/3d151177d6e8931ed6467d41c5ce7ef2140f3d03)), closes [#3965](https://github.com/finos/architecture-as-code/issues/3965)
* let extension forms take file uploads ([#3997](https://github.com/finos/architecture-as-code/issues/3997)) ([8e9f70b](https://github.com/finos/architecture-as-code/commit/8e9f70b0178193172bd6c934cae014d960bc3a3c)), closes [#3974](https://github.com/finos/architecture-as-code/issues/3974)
* let the chat provider open the conversation for the shared architecture ([#4033](https://github.com/finos/architecture-as-code/issues/4033)) ([00d5d1c](https://github.com/finos/architecture-as-code/commit/00d5d1c5c3bd76394050e48f58f826cb48ca1d48)), closes [#4026](https://github.com/finos/architecture-as-code/issues/4026)
* let the extension service decide who sees the chat ([#4058](https://github.com/finos/architecture-as-code/issues/4058)) ([16cfb3f](https://github.com/finos/architecture-as-code/commit/16cfb3f095f674f490d09791c79b577efc2b6956)), closes [#4051](https://github.com/finos/architecture-as-code/issues/4051)
* load the chat companion again after each reply ([#4055](https://github.com/finos/architecture-as-code/issues/4055)) ([fe378a9](https://github.com/finos/architecture-as-code/commit/fe378a97a4e12992d9f56007f1eacfe7453e9adb)), closes [#4053](https://github.com/finos/architecture-as-code/issues/4053)
* make the chat companion divider easy to find and grab ([#4109](https://github.com/finos/architecture-as-code/issues/4109)) ([de4b956](https://github.com/finos/architecture-as-code/commit/de4b956b304e94f1fec4a972f92cf263c5e3068a))
* move the tools to CALM schema 1.4 ([#4072](https://github.com/finos/architecture-as-code/issues/4072)) ([314388f](https://github.com/finos/architecture-as-code/commit/314388f7af5481142c95b79f0dce87ed9dcdf990))
* open a wizard step from a screen link ([#4031](https://github.com/finos/architecture-as-code/issues/4031)) ([ce42f9a](https://github.com/finos/architecture-as-code/commit/ce42f9a9d0f02c5951584b8d565de18e8319da3a)), closes [#4024](https://github.com/finos/architecture-as-code/issues/4024)
* pack the top-level containers of the native diagram ([#3978](https://github.com/finos/architecture-as-code/issues/3978)) ([71c9fba](https://github.com/finos/architecture-as-code/commit/71c9fba84a59bc9fe13061cf0de1429730a76fdf))
* read write stamps from git in GitHub mode ([#3917](https://github.com/finos/architecture-as-code/issues/3917)) ([c545714](https://github.com/finos/architecture-as-code/commit/c5457141cf299bd57a68e0abbff5b3a066747913))
* remove the generic Decorators tab ([#3970](https://github.com/finos/architecture-as-code/issues/3970)) ([e4f408d](https://github.com/finos/architecture-as-code/commit/e4f408dbdbc317d14db7707b4d540544a8b37a98)), closes [#3966](https://github.com/finos/architecture-as-code/issues/3966)
* resize the chat companion and the inspector, and keep the inspector after a reload ([#4047](https://github.com/finos/architecture-as-code/issues/4047)) ([216b83a](https://github.com/finos/architecture-as-code/commit/216b83a81ca01b7f98e3360137e20fba40849aca)), closes [#4046](https://github.com/finos/architecture-as-code/issues/4046)
* send hubData with chat messages and let users share a namespace with the chat ([#4059](https://github.com/finos/architecture-as-code/issues/4059)) ([812cc00](https://github.com/finos/architecture-as-code/commit/812cc00f70021ae6c60fdfbfaa366626fd4c2a5f)), closes [#4049](https://github.com/finos/architecture-as-code/issues/4049)
* show a designer tab with the chat in the inspector ([#4043](https://github.com/finos/architecture-as-code/issues/4043)) ([8574342](https://github.com/finos/architecture-as-code/commit/85743426bf0ff3bc120a7e96ce3ee6c9ade5a796)), closes [#4040](https://github.com/finos/architecture-as-code/issues/4040)
* show a status event for progress in a chat reply ([#4056](https://github.com/finos/architecture-as-code/issues/4056)) ([ef65a31](https://github.com/finos/architecture-as-code/commit/ef65a31ca165d10bd160c450c114ae2ade988ec4)), closes [#4052](https://github.com/finos/architecture-as-code/issues/4052)
* show who created and updated each version ([#3918](https://github.com/finos/architecture-as-code/issues/3918)) ([7e92f38](https://github.com/finos/architecture-as-code/commit/7e92f38760d58ad147e52de4c71c32548021e48e))
* store metadata and archive state for documents and versions ([#3935](https://github.com/finos/architecture-as-code/issues/3935)) ([867d4ea](https://github.com/finos/architecture-as-code/commit/867d4ea45d37f94b3f7f9a803377e6ba40364e68))

### 🐛 Bug Fixes

* encode path segments in resource requests and routes ([#3932](https://github.com/finos/architecture-as-code/issues/3932)) ([3cb67f5](https://github.com/finos/architecture-as-code/commit/3cb67f570c8d360533c1998333a52ffee5a16641))
* keep the chat at the end of the conversation while the reader is there ([#4029](https://github.com/finos/architecture-as-code/issues/4029)) ([58d655f](https://github.com/finos/architecture-as-code/commit/58d655f3e91b4fd2d713f6b0301982132538ab87)), closes [#4022](https://github.com/finos/architecture-as-code/issues/4022)
* let large diagrams zoom to fit and to a readable size ([#3956](https://github.com/finos/architecture-as-code/issues/3956)) ([79bacd4](https://github.com/finos/architecture-as-code/commit/79bacd4b1a90f752de090e20583cc228f3ec497c))
* make controls panel node chips keyboard accessible ([#4015](https://github.com/finos/architecture-as-code/issues/4015)) ([2060510](https://github.com/finos/architecture-as-code/commit/20605106004a4631f826cd7e8c302fa853ef29cb))
* make search comboboxes accessible to keyboard and screen readers ([#4007](https://github.com/finos/architecture-as-code/issues/4007)) ([704bd76](https://github.com/finos/architecture-as-code/commit/704bd76c1b5c1243f787b747aecd022291b11ee0))
* open the details of a decorator badge on a relationship ([#4069](https://github.com/finos/architecture-as-code/issues/4069)) ([ea9295c](https://github.com/finos/architecture-as-code/commit/ea9295cd2270df6c4ac28e07f308d6c6422ea10c)), closes [#4068](https://github.com/finos/architecture-as-code/issues/4068)
* override css-what to 8.1.0 for the new parser advisories ([#4063](https://github.com/finos/architecture-as-code/issues/4063)) ([a259c88](https://github.com/finos/architecture-as-code/commit/a259c8891c63b4cbd3ae5812e0753137d97cbbcd))
* stop a diagram drag-pan from selecting text ([#3950](https://github.com/finos/architecture-as-code/issues/3950)) ([9bbae4e](https://github.com/finos/architecture-as-code/commit/9bbae4ef701e268254ff7c5cf3fed1a9d298779a)), closes [#3949](https://github.com/finos/architecture-as-code/issues/3949)
* update vulnerable npm packages in package-lock.json ([#3933](https://github.com/finos/architecture-as-code/issues/3933)) ([4bd962b](https://github.com/finos/architecture-as-code/commit/4bd962b1ed9f6c2d8e6e2b8918153546ed3285a4))
* update vulnerable npm packages in package-lock.json ([#3952](https://github.com/finos/architecture-as-code/issues/3952)) ([2ace155](https://github.com/finos/architecture-as-code/commit/2ace155fe02ed854db91b0da24f44af7f4053e4f))
* update vulnerable npm packages in package-lock.json ([#3963](https://github.com/finos/architecture-as-code/issues/3963)) ([b4ac8b2](https://github.com/finos/architecture-as-code/commit/b4ac8b2e191c964c204eede52c09f47e500fbb20))
* validate GitHub branch names and isolate sync failures ([#4037](https://github.com/finos/architecture-as-code/issues/4037)) ([62b77f6](https://github.com/finos/architecture-as-code/commit/62b77f64d415b1624a3e68fbd0258c42e8fae234))
* verify GitHub clone origin and move clones out of /tmp ([#3993](https://github.com/finos/architecture-as-code/issues/3993)) ([1be99c0](https://github.com/finos/architecture-as-code/commit/1be99c0d061b2141b850d896330aa3b8a5de4234))

### ⚡ Performance Improvements

* keep large diagrams smooth to pan and zoom ([#3955](https://github.com/finos/architecture-as-code/issues/3955)) ([25c5f14](https://github.com/finos/architecture-as-code/commit/25c5f14b3781e5cdb12a725b27cac5e7209d700b))
## [0.10.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.9.0...calm-hub-v0.10.0) (2026-12-01)

### 🚀 Features

* add opt-in authenticated read for namespaces without groups ([#3785](https://github.com/finos/architecture-as-code/issues/3785)) ([8189b09](https://github.com/finos/architecture-as-code/commit/8189b09b94eb91a19234edc04406f9b6dd6fa0cf))
* add unified resource id abstractions ([#3831](https://github.com/finos/architecture-as-code/issues/3831)) ([8956b25](https://github.com/finos/architecture-as-code/commit/8956b258b3effa394cde702030d2817b9a353f3d))
* resolve github resource identity from file paths ([#3832](https://github.com/finos/architecture-as-code/issues/3832)) ([73f7d52](https://github.com/finos/architecture-as-code/commit/73f7d528eeb6c15dd80b85b2c78de7df6cc7dfac))
* update clients and docs for string resource ids ([#3834](https://github.com/finos/architecture-as-code/issues/3834)) ([3de33e0](https://github.com/finos/architecture-as-code/commit/3de33e048698546aa13c7795fc286ca8839cf1f2))

### 🐛 Bug Fixes

* check DocumentStore in NamespaceContentService.hasContent ([#3887](https://github.com/finos/architecture-as-code/issues/3887)) ([f827aab](https://github.com/finos/architecture-as-code/commit/f827aab0a519a73dfb662750701978bb22cb292f)), closes [#3886](https://github.com/finos/architecture-as-code/issues/3886)
* guard missing optional arrays in AdrRenderer ([#3902](https://github.com/finos/architecture-as-code/issues/3902)) ([d6b4158](https://github.com/finos/architecture-as-code/commit/d6b415860d8d6052b8d601eed394bd563959286f)), closes [#3901](https://github.com/finos/architecture-as-code/issues/3901)
* prefer untagged GitHub resources and align remaining clients with string ids ([#3877](https://github.com/finos/architecture-as-code/issues/3877)) ([0b71489](https://github.com/finos/architecture-as-code/commit/0b7148976269749d845076ed6b8750868206a559))
* return no namespaces from NamespaceAccessFilter outside a request ([#3806](https://github.com/finos/architecture-as-code/issues/3806)) ([69195d7](https://github.com/finos/architecture-as-code/commit/69195d7588f3acde49b07e82d4ea7527fea52b46)), closes [#3097](https://github.com/finos/architecture-as-code/issues/3097)
* update dependency react-dropzone to v15 ([#3907](https://github.com/finos/architecture-as-code/issues/3907)) ([c47d7d3](https://github.com/finos/architecture-as-code/commit/c47d7d3e6a80e679a42b55ff23c3199aca8e2f48))
* update dependency react-dropzone to v20 ([#3910](https://github.com/finos/architecture-as-code/issues/3910)) ([e9ec9e3](https://github.com/finos/architecture-as-code/commit/e9ec9e3496b5e7a9b7b0f139bfb8c9caee8dcd07))
* update dependency shiki to v4 ([#3911](https://github.com/finos/architecture-as-code/issues/3911)) ([6980391](https://github.com/finos/architecture-as-code/commit/69803911d6af94f593b8c0c8bca46ed1bcf6a707))
## [0.9.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.8.0...calm-hub-v0.9.0) (2026-11-24)

### 🚀 Features

* add declarative extension forms ([#3815](https://github.com/finos/architecture-as-code/issues/3815)) ([ced8547](https://github.com/finos/architecture-as-code/commit/ced854794e44c67c835fbb9aa64f865a179f0c5c))
* add extension search providers ([#3818](https://github.com/finos/architecture-as-code/issues/3818)) ([338d62e](https://github.com/finos/architecture-as-code/commit/338d62ed9cd028576d3f5d386afb066d68bc34e3))
* add safe extension logos ([#3810](https://github.com/finos/architecture-as-code/issues/3810)) ([a71aebf](https://github.com/finos/architecture-as-code/commit/a71aebf4ea549e4065da280811ac0215677aab48))
* answer searches with extension chat ([#3819](https://github.com/finos/architecture-as-code/issues/3819)) ([63393cf](https://github.com/finos/architecture-as-code/commit/63393cf1067088baace44b70163fff66a47890bc))
* filter extension tables from summary tiles ([#3814](https://github.com/finos/architecture-as-code/issues/3814)) ([12507f8](https://github.com/finos/architecture-as-code/commit/12507f829a185f006e3c9564345b28b8996a2c8d))
* group extension screens and cards ([#3811](https://github.com/finos/architecture-as-code/issues/3811)) ([68629a6](https://github.com/finos/architecture-as-code/commit/68629a6128dac2a364bbdec37176d1fd777fae4f))
* open extension views beside diagrams ([#3817](https://github.com/finos/architecture-as-code/issues/3817)) ([bde34e5](https://github.com/finos/architecture-as-code/commit/bde34e5389a42869f2cd9f2aba48ff0b246e847f))
* preserve extension navigation context ([#3813](https://github.com/finos/architecture-as-code/issues/3813)) ([789408f](https://github.com/finos/architecture-as-code/commit/789408fab859eab9e3f112c9f67947d7d1ddbada))
* show decorators on C4 diagram lenses ([#3820](https://github.com/finos/architecture-as-code/issues/3820)) ([4fadc77](https://github.com/finos/architecture-as-code/commit/4fadc7743e292f892a445428f7fc1a09dda90fff))
* support organisation branding and navigation ([#3812](https://github.com/finos/architecture-as-code/issues/3812)) ([7791971](https://github.com/finos/architecture-as-code/commit/7791971f9cbe0e48e79f5e9eb1f0f33def9afbfe)), closes [#3795](https://github.com/finos/architecture-as-code/issues/3795)

### 🐛 Bug Fixes

* find pattern form targets in allOf ([#3825](https://github.com/finos/architecture-as-code/issues/3825)) ([98f2e06](https://github.com/finos/architecture-as-code/commit/98f2e06f8aaa7190955e95054383e394eb133a1f))
* harden inspector recovery and responsive state ([#3827](https://github.com/finos/architecture-as-code/issues/3827)) ([97a6320](https://github.com/finos/architecture-as-code/commit/97a6320e83c5c9238689bf05e6bab501f35697af))
## [0.8.0](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.7.7...calm-hub-v0.8.0) (2026-11-17)

### ⚠ BREAKING CHANGES

* a client that sends creationDateTime, updateDateTime,
supersededDateTime, supersedes or supersededBy on a decorator now gets
400. Hub sets these fields.

Amp-Thread-ID: https://ampcode.com/threads/T-01a1d651-f0a1-710b-8566-7d7c5179105b

Co-authored-by: Amp <amp@ampcode.com>
* reserve decorator types, check decorator schemas and keep history (#3703)

### 🚀 Features

* add a 'Can edit' scope filter to the namespace and domain lists ([#3758](https://github.com/finos/architecture-as-code/issues/3758)) ([5a78c61](https://github.com/finos/architecture-as-code/commit/5a78c6142e366d1ced380d9d0f08e585ead42658)), closes [#3757](https://github.com/finos/architecture-as-code/issues/3757)
* add a diagram tab registry and a generic Decorators view ([#3702](https://github.com/finos/architecture-as-code/issues/3702)) ([dcb00f9](https://github.com/finos/architecture-as-code/commit/dcb00f93de23ceced2f4156d11f77bd1cf998dc6))
* add a starter architecture to new personal namespaces ([#3694](https://github.com/finos/architecture-as-code/issues/3694)) ([a4d2a9c](https://github.com/finos/architecture-as-code/commit/a4d2a9ca34a22aa181b56a06260845bcebae0d29))
* add a text size control to the diagram toolbar ([#3647](https://github.com/finos/architecture-as-code/issues/3647)) ([12b94c1](https://github.com/finos/architecture-as-code/commit/12b94c1c0261578a75452b168915f092e6e08ffd))
* add diagram lenses that extensions provide ([#3771](https://github.com/finos/architecture-as-code/issues/3771)) ([12d8839](https://github.com/finos/architecture-as-code/commit/12d88399601f8016bf2d5d56c5f15464237b486f))
* add MCP tools for extension commands ([#3712](https://github.com/finos/architecture-as-code/issues/3712)) ([471dad6](https://github.com/finos/architecture-as-code/commit/471dad65289cdc0f070505ca3b1ddc7ca3ee2a9d))
* add personal namespaces ([#3690](https://github.com/finos/architecture-as-code/issues/3690)) ([684eff8](https://github.com/finos/architecture-as-code/commit/684eff8af154c2a33cc52b9821c1c7b1b7f30192))
* add the personal namespace card ([#3692](https://github.com/finos/architecture-as-code/issues/3692)) ([f5898a2](https://github.com/finos/architecture-as-code/commit/f5898a249c8a0b056a25ba511c8974a4a65684da))
* add versioned conventions with inherited namespace defaults ([#3744](https://github.com/finos/architecture-as-code/issues/3744)) ([b45be1e](https://github.com/finos/architecture-as-code/commit/b45be1ed07c0d04469409952e042fa275a1e60db))
* check extension command input patterns in linear time ([#3711](https://github.com/finos/architecture-as-code/issues/3711)) ([685f5f8](https://github.com/finos/architecture-as-code/commit/685f5f8fa333936c1498f6626629c06bef4e1839))
* draw decorator overlays and show deployments as a decorator view ([#3705](https://github.com/finos/architecture-as-code/issues/3705)) ([9c52886](https://github.com/finos/architecture-as-code/commit/9c52886614bf5e175058da091069244dbd9453e7))
* export the diagram as an SVG or PNG image ([#3652](https://github.com/finos/architecture-as-code/issues/3652)) ([135e959](https://github.com/finos/architecture-as-code/commit/135e959c7d84267a16b0ee0f5cfa83bd568b1937))
* give extension contributions one place each in the UI ([#3713](https://github.com/finos/architecture-as-code/issues/3713)) ([f68eb13](https://github.com/finos/architecture-as-code/commit/f68eb13d3c659326fd051b5fa9e88be04dc3a311))
* hide write tools from MCP tools/list on a read-only Hub ([#3721](https://github.com/finos/architecture-as-code/issues/3721)) ([fb76677](https://github.com/finos/architecture-as-code/commit/fb766775a638eba87425dd4c670f30dd49d92451))
* list conventions and the namespace default on the namespace page ([#3746](https://github.com/finos/architecture-as-code/issues/3746)) ([aef594e](https://github.com/finos/architecture-as-code/commit/aef594e32515fc3bd6dd1a2921a67876805704fd))
* load decorator views from the extension registry ([#3709](https://github.com/finos/architecture-as-code/issues/3709)) ([2dc48b0](https://github.com/finos/architecture-as-code/commit/2dc48b0981fba06513dcb6c2c9ab37f9805b5f44))
* load extension manifests and list them at /api/calm/extensions ([#3704](https://github.com/finos/architecture-as-code/issues/3704)) ([ef195db](https://github.com/finos/architecture-as-code/commit/ef195db61ca6b2441cb40d651249f07290434ac8))
* manage group grants in the admin UI ([#3683](https://github.com/finos/architecture-as-code/issues/3683)) ([0ee1925](https://github.com/finos/architecture-as-code/commit/0ee1925fbc7d2aa6d29c2b82e68d3454119b9390))
* proxy extension routes with a signed identity assertion ([#3707](https://github.com/finos/architecture-as-code/issues/3707)) ([55a173f](https://github.com/finos/architecture-as-code/commit/55a173fbcb3b26ce17b91a55864173f70a06b0ee))
* render Tier 1 extension blocks ([#3708](https://github.com/finos/architecture-as-code/issues/3708)) ([670f4eb](https://github.com/finos/architecture-as-code/commit/670f4eb087b730246bf1faee52cc79920d1cc902))
* reserve decorator types, check decorator schemas and keep history ([#3703](https://github.com/finos/architecture-as-code/issues/3703)) ([e4040ea](https://github.com/finos/architecture-as-code/commit/e4040ea72581394abbbc60921d2ff245560e31ca))
* set decorator timestamps in Hub ([#3716](https://github.com/finos/architecture-as-code/issues/3716)) ([100b49a](https://github.com/finos/architecture-as-code/commit/100b49ac42b8ef1e09281e12192c9155d0caa8a5))
* show extension lenses in the Diagram tab ([#3749](https://github.com/finos/architecture-as-code/issues/3749)) ([d9fd607](https://github.com/finos/architecture-as-code/commit/d9fd6078c249fc7e2f17fde190a05e25fc413e92))
* sign an identity assertion for extensions and publish a JWKS ([#3706](https://github.com/finos/architecture-as-code/issues/3706)) ([d08d6bc](https://github.com/finos/architecture-as-code/commit/d08d6bc39f655badd142fd12219be1b98dec6a73))
* support group entitlements with LDAP group membership ([#3682](https://github.com/finos/architecture-as-code/issues/3682)) ([1bec366](https://github.com/finos/architecture-as-code/commit/1bec366348281a58ec4ce0968634ceaa08fc18fa))
* toggle decorator overlays per extension ([#3714](https://github.com/finos/architecture-as-code/issues/3714)) ([2581e80](https://github.com/finos/architecture-as-code/commit/2581e808c38f18ae84491650e33625e968736cbd))

### 🐛 Bug Fixes

* accept commit SHA versions in MCP read tools ([#3761](https://github.com/finos/architecture-as-code/issues/3761)) ([f514e08](https://github.com/finos/architecture-as-code/commit/f514e084e5dd5c4007e89b0513eac5dedfa330ee))
* refuse MCP write tools on a read-only Hub ([#3699](https://github.com/finos/architecture-as-code/issues/3699)) ([cc61052](https://github.com/finos/architecture-as-code/commit/cc61052d9e89b2d10a06cc505b70e29f3632b12f))
* stop the navbar controls covering the logo at lg widths ([#3770](https://github.com/finos/architecture-as-code/issues/3770)) ([c3b77fd](https://github.com/finos/architecture-as-code/commit/c3b77fda3fc374d614b8fb0a4017cfd3b29f3b4c)), closes [#3522](https://github.com/finos/architecture-as-code/issues/3522)
* stop the React Flow nodeTypes warning under StrictMode ([#3665](https://github.com/finos/architecture-as-code/issues/3665)) ([ee3b7ae](https://github.com/finos/architecture-as-code/commit/ee3b7ae1d9f722357ba621c3183ca804c10c7acb)), closes [#3506](https://github.com/finos/architecture-as-code/issues/3506)

### 📚 Documentation

* model the CALM Hub extensions design in CALM ([#3582](https://github.com/finos/architecture-as-code/issues/3582)) ([1070320](https://github.com/finos/architecture-as-code/commit/107032061a24dd2cc8429e37db18e16fb745fce1))
* propose architecture validation, store write seam and reserved decorator ADRs ([#3581](https://github.com/finos/architecture-as-code/issues/3581)) ([7b130fd](https://github.com/finos/architecture-as-code/commit/7b130fd0893a9e2a487dce2d8ea2fba5a315f6dc))
* propose personal namespaces in ADR 0018 ([#3688](https://github.com/finos/architecture-as-code/issues/3688)) ([2e7d32b](https://github.com/finos/architecture-as-code/commit/2e7d32bafb199d2bebe5c1ed74e3cc637d18ee68))
## [0.7.7](https://github.com/finos/architecture-as-code/compare/calm-hub-v0.7.6...calm-hub-v0.7.7) (2026-11-11)

### 🚀 Features

* a grab handle to drag the details panel wider ([#3413](https://github.com/finos/architecture-as-code/issues/3413)) ([3bbff1b](https://github.com/finos/architecture-as-code/commit/3bbff1b83b0496d55eb346fd028302d56a56dad2))
* add -Pserver-only Maven profile to skip the frontend build ([#2951](https://github.com/finos/architecture-as-code/issues/2951)) ([698844a](https://github.com/finos/architecture-as-code/commit/698844a661e59f343f6e0cc95f2c221700e66a6c))
* add a presentation mode with larger text ([#3415](https://github.com/finos/architecture-as-code/issues/3415)) ([0221087](https://github.com/finos/architecture-as-code/commit/0221087192c095e1859443e7d922fed2d98f5525))
* add audit logging for mutating operations ([#2842](https://github.com/finos/architecture-as-code/issues/2842)) ([14418e0](https://github.com/finos/architecture-as-code/commit/14418e0a248f4bfed1bb008ffd9ae2da76850420))
* add calm collection with startup schema migration runner ([#2897](https://github.com/finos/architecture-as-code/issues/2897)) ([ce0cc21](https://github.com/finos/architecture-as-code/commit/ce0cc21931ffb447069210535279d1e32fceea7d))
* add EC2 deployment folder with Watchtower auto-update ([#2796](https://github.com/finos/architecture-as-code/issues/2796)) ([bccd882](https://github.com/finos/architecture-as-code/commit/bccd8823edf9ae8c376fbe4ca58cf8818963618d))
* add GLOBAL_ADMIN-gated delete endpoints for all resource types ([#3020](https://github.com/finos/architecture-as-code/issues/3020)) ([565251e](https://github.com/finos/architecture-as-code/commit/565251ef0edb60daeafcbbf4bbba5eb1ab372622))
* add layout persistence support for patterns ([#2969](https://github.com/finos/architecture-as-code/issues/2969)) ([effbcd4](https://github.com/finos/architecture-as-code/commit/effbcd4f52c7623f9454142eabdfdb66948097fa))
* add shared default layout persistence for CALM Hub architecture diagrams ([b9f465a](https://github.com/finos/architecture-as-code/commit/b9f465a66b086a3d2dcfa15b17d74342df7aecbd))
* add snapshot versions for iterating before publish ([#3122](https://github.com/finos/architecture-as-code/issues/3122)) ([6ea93e6](https://github.com/finos/architecture-as-code/commit/6ea93e61c36c0fa9732d11f2c80019998bc6cb31))
* add the layout index migration for the flat storage shape ([a421757](https://github.com/finos/architecture-as-code/commit/a4217576a5ca3eec8796312f6c4925d49ddde336))
* add timelines to name-based mapping API ([#3631](https://github.com/finos/architecture-as-code/issues/3631)) ([ae17425](https://github.com/finos/architecture-as-code/commit/ae174251590fbef79a4a99689f2c76a21605f553))
* add versioned document endpoints (Issue [#2982](https://github.com/finos/architecture-as-code/issues/2982)) ([#3002](https://github.com/finos/architecture-as-code/issues/3002)) ([a8d01c5](https://github.com/finos/architecture-as-code/commit/a8d01c54394990a9eec3793e09e27e16a1140a21))
* adding detailed architecture navigation ([#2799](https://github.com/finos/architecture-as-code/issues/2799)) ([75fcdbf](https://github.com/finos/architecture-as-code/commit/75fcdbf3e8b6f4556ea524964e52beb146e91430))
* browse rail, URL routing and counts endpoint ([#2761](https://github.com/finos/architecture-as-code/issues/2761)) ([6104751](https://github.com/finos/architecture-as-code/commit/61047513648a54f21cbb9fa8c101581e95483a16))
* control-domain controls as a card grid with a detail panel ([#2766](https://github.com/finos/architecture-as-code/issues/2766)) ([b3cf78b](https://github.com/finos/architecture-as-code/commit/b3cf78bf4dfbace950a487cee318df8fd6fc0b3b))
* deep link controls from the domain page ([#3171](https://github.com/finos/architecture-as-code/issues/3171)) ([cd44ebf](https://github.com/finos/architecture-as-code/commit/cd44ebf0ba78bec7ec4544ec61221816abf97d5f))
* draw each element's latest decision on the diagram ([#3452](https://github.com/finos/architecture-as-code/issues/3452)) ([0a02916](https://github.com/finos/architecture-as-code/commit/0a029168c15f75ef8cd6a8314cd8dd85d111da79))
* draw nodes with several parents in every parent ([#3576](https://github.com/finos/architecture-as-code/issues/3576)) ([e4b25ea](https://github.com/finos/architecture-as-code/commit/e4b25ea129ad7c2035c0d4c043d09e1d51b5c7db))
* expose customId on resources and use in UI when present ([#2991](https://github.com/finos/architecture-as-code/issues/2991)) ([9296b23](https://github.com/finos/architecture-as-code/commit/9296b2314a2925f6ee2e5c750f774a20bd626f80))
* find the architectures that implement a pattern version ([#3165](https://github.com/finos/architecture-as-code/issues/3165)) ([4338b6b](https://github.com/finos/architecture-as-code/commit/4338b6b27778ce869d8b57094dfda6cf50d30b1c))
* first-run landing, search disambiguation and dropzone polish ([#2764](https://github.com/finos/architecture-as-code/issues/2764)) ([d4c67fa](https://github.com/finos/architecture-as-code/commit/d4c67faacb4c725e161218108c378596cf8cb3ef))
* fix outdated docstring ([8319a8f](https://github.com/finos/architecture-as-code/commit/8319a8f0e0a5ccb625e63f83efbddb7787536ebf))
* flatten layout storage to one document per architecture ([8c41a62](https://github.com/finos/architecture-as-code/commit/8c41a6252f52a2c6cd5ec9c306636932ec97a7f5))
* header/version document store helpers ([#2884](https://github.com/finos/architecture-as-code/issues/2884), phase 1) ([#2908](https://github.com/finos/architecture-as-code/issues/2908)) ([71b10b3](https://github.com/finos/architecture-as-code/commit/71b10b31fcf222df2e45a72cdd584dff7fd02d13))
* Improve the UI of Controls ([#3037](https://github.com/finos/architecture-as-code/issues/3037)) ([77f5af2](https://github.com/finos/architecture-as-code/commit/77f5af246d0f73203f4cca3af0862b17747a8225))
* loading states and link-based navigation ([a7763ee](https://github.com/finos/architecture-as-code/commit/a7763ee2d4d2a92d40120f11afa181d47cf88ca0)), closes [#2728](https://github.com/finos/architecture-as-code/issues/2728)
* migrate Control storage to the header/version shape ([#2962](https://github.com/finos/architecture-as-code/issues/2962)) ([97eb5d8](https://github.com/finos/architecture-as-code/commit/97eb5d8aa044a495594704ff43def7fabe7773db))
* mobile diagram fit-to-view, visible controls and node bottom-sheet ([#2765](https://github.com/finos/architecture-as-code/issues/2765)) ([53b31d1](https://github.com/finos/architecture-as-code/commit/53b31d13531615668fb68db0b428c59d6bfc5da4))
* move the tools to CALM schema 1.3 ([#3437](https://github.com/finos/architecture-as-code/issues/3437)) ([b142fd9](https://github.com/finos/architecture-as-code/commit/b142fd9e2ce0cea01fbc4ea142d892364c96e09f))
* namespace card-browse page with segmented type tabs ([#2762](https://github.com/finos/architecture-as-code/issues/2762)) ([6f1fc51](https://github.com/finos/architecture-as-code/commit/6f1fc51c6b627a9cb66310e2f5259a0a43f79dd4))
* namespace description editing and namespace/domain deletion ([#2848](https://github.com/finos/architecture-as-code/issues/2848)) ([8bea3ec](https://github.com/finos/architecture-as-code/commit/8bea3ec84ac9affb3f432a85d8904236642ab38f))
* nest namespaces in the Explore rail ([#3119](https://github.com/finos/architecture-as-code/issues/3119)) ([1ec0aa4](https://github.com/finos/architecture-as-code/commit/1ec0aa44b33161468c926a115b77eea8dcf23a94))
* OIDC-driven auth config and VS Code plugin login ([aa24360](https://github.com/finos/architecture-as-code/commit/aa24360714ccfdbf9b41a285b4d935c3e3957846))
* open the node a link names in the details pane ([#3414](https://github.com/finos/architecture-as-code/issues/3414)) ([bd8d17c](https://github.com/finos/architecture-as-code/commit/bd8d17cf6ce76732915b46161aced7b92a0f7137))
* operator-configurable environment pill, identity and links in CALM Hub UI ([#3346](https://github.com/finos/architecture-as-code/issues/3346)) ([9c1cc8f](https://github.com/finos/architecture-as-code/commit/9c1cc8f8460c59e00a422ef7d3cc91166720ed6b))
* paginate namespace summary endpoints (limit/offset) ([#2788](https://github.com/finos/architecture-as-code/issues/2788)) ([531c1c3](https://github.com/finos/architecture-as-code/commit/531c1c3703dc9cfffb16224bb41576d94723679c)), closes [#2780](https://github.com/finos/architecture-as-code/issues/2780)
* refine diagram minimap, node legibility and version timeline ([#2763](https://github.com/finos/architecture-as-code/issues/2763)) ([f218e9e](https://github.com/finos/architecture-as-code/commit/f218e9e5be880971774177bc2a5b5e67e8b76f44))
* reject a layout save for an architecture that does not exist ([483fc89](https://github.com/finos/architecture-as-code/commit/483fc89512484477c525d98f75779863f57ac8ef))
* remove the 2026-03 draft ([#3496](https://github.com/finos/architecture-as-code/issues/3496)) ([732edbf](https://github.com/finos/architecture-as-code/commit/732edbf02e193618bf0c22d95db2c016f255c1bd))
* remove the CALM 1.0 release candidates and the 2025-03 draft ([#3468](https://github.com/finos/architecture-as-code/issues/3468)) ([4dabad5](https://github.com/finos/architecture-as-code/commit/4dabad5e9242f09a419bf0ad8f6aae54ab5bbef2))
* render items catalogues in pattern diagrams ([#3110](https://github.com/finos/architecture-as-code/issues/3110)) ([2f196c1](https://github.com/finos/architecture-as-code/commit/2f196c172f75957bf34c7257e55e2e7d410ba51b))
* revamped browse screen ([#2804](https://github.com/finos/architecture-as-code/issues/2804)) ([d71214e](https://github.com/finos/architecture-as-code/commit/d71214e444ac5e3be851e91c09ff3904d2094a28))
* route malformed detailed-architecture refs to in-app not-found view ([6547fb3](https://github.com/finos/architecture-as-code/commit/6547fb370d2fec17c1add62a61902e80db066846))
* SDLC Common Controls domain, Standard and pattern ([#3253](https://github.com/finos/architecture-as-code/issues/3253)) ([45f61cd](https://github.com/finos/architecture-as-code/commit/45f61cd700fdeb1f1e0145dc9bb7cb43d9f9ffe3))
* seed FluxNova example architectures into read-only hub ([#2914](https://github.com/finos/architecture-as-code/issues/2914)) ([bf701c3](https://github.com/finos/architecture-as-code/commit/bf701c3e3122fdac54c615eaf4d3d0438249cdd9))
* show a Keep CALM modal on 503 responses ([#2899](https://github.com/finos/architecture-as-code/issues/2899)) ([21ff17b](https://github.com/finos/architecture-as-code/commit/21ff17b937b06a0b99c7e186fe4bbcf1cfc3373b))
* show control evaluations on the diagram and in the details panel ([#3451](https://github.com/finos/architecture-as-code/issues/3451)) ([1470089](https://github.com/finos/architecture-as-code/commit/1470089e51a99fb69b6920421131388431e9fc11))
* show namespace descriptions while exploring ([#3284](https://github.com/finos/architecture-as-code/issues/3284)) ([74b077c](https://github.com/finos/architecture-as-code/commit/74b077cb4a2fe998222181fc13070612e85696d3))
* show the architectures that use a pattern version ([#3391](https://github.com/finos/architecture-as-code/issues/3391)) ([7301a6b](https://github.com/finos/architecture-as-code/commit/7301a6b05db2a08c6ea64cb9b81b65e638605f60))
* versioned artefact storage redesign — Architecture ([#2884](https://github.com/finos/architecture-as-code/issues/2884)) ([#2923](https://github.com/finos/architecture-as-code/issues/2923)) ([5fd30bd](https://github.com/finos/architecture-as-code/commit/5fd30bd50bf4d8b6764ee9d14965311c037b4fd0))
* versioned artefact storage redesign — Pattern ([#2884](https://github.com/finos/architecture-as-code/issues/2884)) ([#2934](https://github.com/finos/architecture-as-code/issues/2934)) ([6363a6b](https://github.com/finos/architecture-as-code/commit/6363a6b90d64c5d3c1074cd8c46346efda8073f5))
* versioned artefact storage redesign — remaining five types ([#2884](https://github.com/finos/architecture-as-code/issues/2884)) ([#2935](https://github.com/finos/architecture-as-code/issues/2935)) ([dab1a5c](https://github.com/finos/architecture-as-code/commit/dab1a5cdac264291534f879292e6fd7049d9722c)), closes [#2934](https://github.com/finos/architecture-as-code/issues/2934)
* wire the architecture-existence check into LayoutResource ([f2b96f9](https://github.com/finos/architecture-as-code/commit/f2b96f9d0eadae48f571ebc02b8e605499f3ab6d))

### 🐛 Bug Fixes

* add pause control for diagram animation ([#3275](https://github.com/finos/architecture-as-code/issues/3275)) ([2486faf](https://github.com/finos/architecture-as-code/commit/2486fafb45926c9023cc0c5333801c102dd4fab3))
* add reflection annotation to search DTOs for native build ([#2812](https://github.com/finos/architecture-as-code/issues/2812)) ([2fe2f60](https://github.com/finos/architecture-as-code/commit/2fe2f60c9718f3912a1298de0758f8175472133e))
* address CI feedback on the plugin-auth security rework ([cd8b9ba](https://github.com/finos/architecture-as-code/commit/cd8b9bac2e495917be17decf37bdbf01c48f9458))
* address fifth review round — sparkline vertical overflow and generic spinner label ([1dba077](https://github.com/finos/architecture-as-code/commit/1dba0778106181f12d21faa67126b049264c513c))
* address fourth review round — misleading copy and ambiguous filter-empty state ([117452c](https://github.com/finos/architecture-as-code/commit/117452c58b0f97df283b65189177ca335426f753))
* address review findings on the loading-state and sparkline changes ([f334daa](https://github.com/finos/architecture-as-code/commit/f334daa6e0544ae6450c0a3c774dca32a53a689c))
* address round-2 review feedback on oidc plugin auth ([fa3050b](https://github.com/finos/architecture-as-code/commit/fa3050bd145f1c66f55f4f56d922d3a7d4dd5ad5))
* address second review round on loading-state/sparkline slice ([ae07e8c](https://github.com/finos/architecture-as-code/commit/ae07e8c2569c18ff3dae2caa1ace172ef4e25f59))
* address second round of layout review feedback ([1638fcd](https://github.com/finos/architecture-as-code/commit/1638fcd4df815010547796d518c2a5b174fc6749))
* address security review findings on OIDC plugin auth ([9f7a7dd](https://github.com/finos/architecture-as-code/commit/9f7a7dd9b4658cae98c9c61e2b746ee0513e0dcb))
* address third review round — domain-count failure gap and spinner duplication ([84827d3](https://github.com/finos/architecture-as-code/commit/84827d3de640a9e1b50a6241547a02fdf4e6b2ce))
* announce the highlighted search result to screen readers ([#3426](https://github.com/finos/architecture-as-code/issues/3426)) ([9ab0130](https://github.com/finos/architecture-as-code/commit/9ab01301441abfa35586c17af1867b3c4bb51924))
* apply GLOBAL_ACCESS guard to getUserAccessForNamespaceAndId ([#2974](https://github.com/finos/architecture-as-code/issues/2974)) ([7f78f21](https://github.com/finos/architecture-as-code/commit/7f78f21b77338a9ac83d901f2418d905805fb56e))
* bump Quarkus to 3.40.1 LTS ([#3336](https://github.com/finos/architecture-as-code/issues/3336)) ([3d5bd38](https://github.com/finos/architecture-as-code/commit/3d5bd3825fef7d8c48dd0991d3ad3b85633ce51c))
* close cross-architecture layout-save and lost-write bugs ([270ce0c](https://github.com/finos/architecture-as-code/commit/270ce0c6c7f2e89034cd34de72ae59097ebac0a4))
* close gaps in the SDLC controls pattern and seed ([#3254](https://github.com/finos/architecture-as-code/issues/3254)) ([94aab12](https://github.com/finos/architecture-as-code/commit/94aab12f013bacda5f10005475e94497e98ee6ac))
* declare CALM 1.3 in the seed patterns ([#3513](https://github.com/finos/architecture-as-code/issues/3513)) ([f68a223](https://github.com/finos/architecture-as-code/commit/f68a223619802519595c3e3ef23ef6cdb7425cc1))
* denormalize ADR title onto the header to fix N+1 search cost ([#2958](https://github.com/finos/architecture-as-code/issues/2958)) ([318c207](https://github.com/finos/architecture-as-code/commit/318c20734fd32d780b5a5838096755947b6ffee9)), closes [#2946](https://github.com/finos/architecture-as-code/issues/2946)
* explain patterns that set rules but no structure ([#3256](https://github.com/finos/architecture-as-code/issues/3256)) ([d1a9a97](https://github.com/finos/architecture-as-code/commit/d1a9a97133594bcd934b6f76d44e20b64d4c3192)), closes [#3255](https://github.com/finos/architecture-as-code/issues/3255)
* filter control search results by readable domains ([379e346](https://github.com/finos/architecture-as-code/commit/379e346fc7b0d2ea7970ea31298de0d22744b266))
* find architectures whose $schema capitalises the pattern type ([#3393](https://github.com/finos/architecture-as-code/issues/3393)) ([95944a9](https://github.com/finos/architecture-as-code/commit/95944a968ba4cc98dc4b502efbeb6240d32c2a0f))
* fit the decision callouts in when the diagram loads ([#3473](https://github.com/finos/architecture-as-code/issues/3473)) ([20a36a4](https://github.com/finos/architecture-as-code/commit/20a36a4f81827bed0b91e7ece98e8de39d0af2f4))
* fix React Compiler lint errors and enable the rules ([#3500](https://github.com/finos/architecture-as-code/issues/3500)) ([39d450f](https://github.com/finos/architecture-as-code/commit/39d450fa96cd79fe44575fa0ebdf2e38f78d2c8b))
* give layout save failures a user-readable message ([6927142](https://github.com/finos/architecture-as-code/commit/6927142aa95eb90313fa3cd265f7818e505e0a93))
* harden Mongo stores for multi-instance concurrency ([#2837](https://github.com/finos/architecture-as-code/issues/2837)) ([77db145](https://github.com/finos/architecture-as-code/commit/77db145a6c313f3b58621e3b11efadb5c2322dd2))
* harden Nitrite stores against read/write concurrency race ([#2839](https://github.com/finos/architecture-as-code/issues/2839)) ([b68773d](https://github.com/finos/architecture-as-code/commit/b68773d59edc780de938da336b3e35f0693fa196))
* keep the viewport across a default-layout save ([c9d96e3](https://github.com/finos/architecture-as-code/commit/c9d96e37267b9f327102c375e7e511cea53edf5a))
* make the AI governance seed documents valid CALM ([#3559](https://github.com/finos/architecture-as-code/issues/3559)) ([e0a3525](https://github.com/finos/architecture-as-code/commit/e0a35257e05d0f05fa5f358b34977f469b60d272)), closes [#3469](https://github.com/finos/architecture-as-code/issues/3469)
* map document-too-large on layout overwrite to a 413 ([4c83113](https://github.com/finos/architecture-as-code/commit/4c831132cc8d253ca76589d1a7f8dc72b900af7e))
* map Mongo write failures honestly instead of a false 404 ([#2885](https://github.com/finos/architecture-as-code/issues/2885)) ([f3708bf](https://github.com/finos/architecture-as-code/commit/f3708bfd2c0e39e883754f57df8943a3350a29f6))
* meet WCAG AA contrast for redesign text tokens ([#2989](https://github.com/finos/architecture-as-code/issues/2989)) ([ee8424a](https://github.com/finos/architecture-as-code/commit/ee8424af6776258c98af59ca22369fc5dfff57b9))
* migrate UserAccessStore namespace checks to requireNamespace ([#2973](https://github.com/finos/architecture-as-code/issues/2973)) ([bf40d7d](https://github.com/finos/architecture-as-code/commit/bf40d7d428eb96f92bb35479aa070a020e1115ed))
* mock UserAccessValidator in TestDomainResourceShould ([2f90243](https://github.com/finos/architecture-as-code/commit/2f9024381b7fa2791cec49d0e9471dc99fb2fc21)), closes [#3078](https://github.com/finos/architecture-as-code/issues/3078)
* name CALM 1.3 in the timelines that CALM Hub generates ([#3440](https://github.com/finos/architecture-as-code/issues/3440)) ([b19d99b](https://github.com/finos/architecture-as-code/commit/b19d99b0fe97af4ab57a205d36be02a3f9a15519))
* patch ip-address and webpack-dev-middleware advisories ([#3176](https://github.com/finos/architecture-as-code/issues/3176)) ([f99f254](https://github.com/finos/architecture-as-code/commit/f99f25496139937e1efed0979466d83193f964c7))
* register control DTOs for native reflection ([#2794](https://github.com/finos/architecture-as-code/issues/2794)) ([bb3ab7b](https://github.com/finos/architecture-as-code/commit/bb3ab7bf5265c919acd852861c0216baf3655865))
* reload resource when the hash is edited by hand ([#3531](https://github.com/finos/architecture-as-code/issues/3531)) ([b4c692d](https://github.com/finos/architecture-as-code/commit/b4c692d1078e441a02e9dbc443606e70f9a3f540))
* remove the 2024-04 and 2024-10 draft references ([#3510](https://github.com/finos/architecture-as-code/issues/3510)) ([ed5b066](https://github.com/finos/architecture-as-code/commit/ed5b066203b39b816c3cb723470039c945724b89))
* render GitHub-flavored Markdown in ADRs ([#3344](https://github.com/finos/architecture-as-code/issues/3344)) ([8bb8470](https://github.com/finos/architecture-as-code/commit/8bb8470f963acff3acfd206a7f81911e112c7650))
* repair the native image build and /calm/schemas ([#3508](https://github.com/finos/architecture-as-code/issues/3508)) ([9c0428a](https://github.com/finos/architecture-as-code/commit/9c0428a740f381b610fa0a12829848eaa3b01e51))
* repoint workshop decorator and ADR links at architecture 2 ([#2915](https://github.com/finos/architecture-as-code/issues/2915)) ([6df3266](https://github.com/finos/architecture-as-code/commit/6df3266f59fdc29549386f1edae5390a4e69e4d2))
* report drag-end positions outside the state updater ([#3539](https://github.com/finos/architecture-as-code/issues/3539)) ([5607975](https://github.com/finos/architecture-as-code/commit/560797536ba028489371b0ec0e6b7e09c8a9b25d))
* resolve the OSV Scanner findings that block main ([#3269](https://github.com/finos/architecture-as-code/issues/3269)) ([2b3a2a5](https://github.com/finos/architecture-as-code/commit/2b3a2a5b0317ce8299c408a62a0bdd37bac29f8a))
* resolve the seed base URL after init-nitrite.sh reads -u ([#3372](https://github.com/finos/architecture-as-code/issues/3372)) ([c359ba3](https://github.com/finos/architecture-as-code/commit/c359ba32ff3249862247b4181d944f417f852235))
* resolve three open CodeQL alerts ([#3141](https://github.com/finos/architecture-as-code/issues/3141)) ([4fcf7a0](https://github.com/finos/architecture-as-code/commit/4fcf7a0d49d1293612d7fe8e2a573e172122cae2))
* restore files removed by branch that main still depends on ([b7309a7](https://github.com/finos/architecture-as-code/commit/b7309a7a9fda54909638c09f89ad3a6799f114d1))
* scope resource mapping identity by resource type ([#2971](https://github.com/finos/architecture-as-code/issues/2971)) ([5bbbe62](https://github.com/finos/architecture-as-code/commit/5bbbe626621d48e459716ec7a4c683254711ce57))
* scroll the collapsed rail and keep its fly-out on screen ([#3178](https://github.com/finos/architecture-as-code/issues/3178)) ([8be1440](https://github.com/finos/architecture-as-code/commit/8be14402082d7deb12b741c1d19b75db52b646c9))
* security hardening for ec2 stack and read-only deployment ([#2798](https://github.com/finos/architecture-as-code/issues/2798)) ([d249a3d](https://github.com/finos/architecture-as-code/commit/d249a3dd85f81a414b0728fe228ad1b2bebaa97f))
* seed the released decorator standards ([#3435](https://github.com/finos/architecture-as-code/issues/3435)) ([8641908](https://github.com/finos/architecture-as-code/commit/8641908bc71d33a56168bf1e622c6b2d04d7519c))
* seed the released schemas from the npm copy and own the interface seed ([#3368](https://github.com/finos/architecture-as-code/issues/3368)) ([3678be5](https://github.com/finos/architecture-as-code/commit/3678be543fc3855d0ad5086709b13694e77e5d18))
* serve hub.calm.finos.org $id values from the read-only images ([#3461](https://github.com/finos/architecture-as-code/issues/3461)) ([f241413](https://github.com/finos/architecture-as-code/commit/f241413b9b8c8d55ad3e5fa2388d5cb47eb17c77))
* skip a search result with no owner when a filter applies ([379e346](https://github.com/finos/architecture-as-code/commit/379e346fc7b0d2ea7970ea31298de0d22744b266))
* sort namespace and domain lists alphabetically ([#2838](https://github.com/finos/architecture-as-code/issues/2838)) ([9d7adc7](https://github.com/finos/architecture-as-code/commit/9d7adc783de4e16e53bb8b309306ad73e6f683ce))
* start the standalone dev loop without Docker ([#3313](https://github.com/finos/architecture-as-code/issues/3313)) ([2ca4888](https://github.com/finos/architecture-as-code/commit/2ca4888b5d3c2435247aefb3a7c991dd18698b8f))
* stop a new onPositionsChange identity re-running the parse effect ([b6c9e35](https://github.com/finos/architecture-as-code/commit/b6c9e35fa297f19ea5cf393d6a5085fcf76361a1))
* stop navbar actions covering the logo on narrow screens ([#3517](https://github.com/finos/architecture-as-code/issues/3517)) ([6c1b420](https://github.com/finos/architecture-as-code/commit/6c1b4205d5749972e7691b901566d6b5295122a0))
* stop redirect after selecting latest timeline moment ([#3291](https://github.com/finos/architecture-as-code/issues/3291)) ([81af5ab](https://github.com/finos/architecture-as-code/commit/81af5ab5af6ffe8cc29fd7d7235b14bfbebfc982))
* stop test config shadowing the main application.properties ([#2910](https://github.com/finos/architecture-as-code/issues/2910)) ([036edf0](https://github.com/finos/architecture-as-code/commit/036edf032593aea4ade1c420ffc3620b2a200760))
* stop the graph keying scratch storage off an unresolved slug ([801b9e4](https://github.com/finos/architecture-as-code/commit/801b9e46a1c687821850a58bc6c42a2908533bef))
* stop treating the layout shape as a CALM schema ([f0677cf](https://github.com/finos/architecture-as-code/commit/f0677cf6a1cb059f9339b729297fbbf594842846))
* stream nitrite seed payloads via stdin to avoid Windows arg limit ([#3123](https://github.com/finos/architecture-as-code/issues/3123)) ([5015998](https://github.com/finos/architecture-as-code/commit/501599877e3e3be576087ee1c820d2a41c7af3a9))
* surface layout save errors inline on desktop and mobile ([0e0306b](https://github.com/finos/architecture-as-code/commit/0e0306b99c578d29679c593742eedf47cd7f57d2))
* throw GitHubModeNotSupportedException from admin reads ([#3088](https://github.com/finos/architecture-as-code/issues/3088)) ([#3588](https://github.com/finos/architecture-as-code/issues/3588)) ([5735af2](https://github.com/finos/architecture-as-code/commit/5735af2eee2e22bba6d5e2cf8f16ef769051b82b))
* unify node style metadata key on standard-node-style ([#3587](https://github.com/finos/architecture-as-code/issues/3587)) ([03f31f3](https://github.com/finos/architecture-as-code/commit/03f31f376ebcadcf2b2a7a95e0180bde748dc9f1))
* update @modelcontextprotocol/sdk to 1.31.0 and rimraf to 6.1.3 ([#3273](https://github.com/finos/architecture-as-code/issues/3273)) ([38dd1f6](https://github.com/finos/architecture-as-code/commit/38dd1f66eb6c422be9cac135ae3ecd6a6946b9dc))
* update body-parser to patch GHSA-27r3-jxmh-p828 ([#3423](https://github.com/finos/architecture-as-code/issues/3423)) ([ae72c81](https://github.com/finos/architecture-as-code/commit/ae72c81bc56cbef0b6a23295072b47da9650e892))
* update dependency org.eclipse.jgit:org.eclipse.jgit to v7.2.1.202505142326-r [security] ([#3071](https://github.com/finos/architecture-as-code/issues/3071)) ([be8eff6](https://github.com/finos/architecture-as-code/commit/be8eff6620cfaeaa921e0541b9dfc05fa2548af5))
* update next to 15.5.27 and let Renovate raise OSV fix PRs ([#3285](https://github.com/finos/architecture-as-code/issues/3285)) ([36bc2c2](https://github.com/finos/architecture-as-code/commit/36bc2c2e2a69f3667df6586e54cb2fcb4bc3c09a))
* update Nitrite to 4.5.0 for GHSA-9297-g93h-86gg ([#3470](https://github.com/finos/architecture-as-code/issues/3470)) ([3f710ce](https://github.com/finos/architecture-as-code/commit/3f710cef99d161f3c25cbe0a0c4f578bbcc1837e))
* update Nitrite to 5.4.2 and store decorators as Nitrite documents ([#3480](https://github.com/finos/architecture-as-code/issues/3480)) ([e6fe2e0](https://github.com/finos/architecture-as-code/commit/e6fe2e03deba8b8db10f3b9dd039f1e22e26f6af))
* update patch updates ([#3643](https://github.com/finos/architecture-as-code/issues/3643)) ([bf3ba7e](https://github.com/finos/architecture-as-code/commit/bf3ba7ef4fe97d3aeadec643d388629d6599bf6f))
* update Quarkus to 3.40.1.1 and Guava to 33.7.2 for GHSA-xxph-c9ww-hj94 ([#3538](https://github.com/finos/architecture-as-code/issues/3538)) ([3ebae7f](https://github.com/finos/architecture-as-code/commit/3ebae7f53dfb3864e22a2634b803ca10b4f6d3bc))
* update shell-quote to 1.11.0 and sharp to 0.35.5 ([#3272](https://github.com/finos/architecture-as-code/issues/3272)) ([f5fe1b3](https://github.com/finos/architecture-as-code/commit/f5fe1b3387b0e318c9cfdce6e0e75eabd3c059ea))
* update vulnerable npm packages in package-lock.json ([#3292](https://github.com/finos/architecture-as-code/issues/3292)) ([4ba2f1b](https://github.com/finos/architecture-as-code/commit/4ba2f1b17c3809d37cb601a1264f337037036610))
* update vulnerable npm packages in package-lock.json ([#3392](https://github.com/finos/architecture-as-code/issues/3392)) ([917180b](https://github.com/finos/architecture-as-code/commit/917180bbcdf8b3fb78082e2e31f26ce9bf86d3e5))
* update vulnerable npm packages in package-lock.json ([#3398](https://github.com/finos/architecture-as-code/issues/3398)) ([459ff16](https://github.com/finos/architecture-as-code/commit/459ff165c644a4da0afe0a9daaf911d43c6efcb2))
* update vulnerable npm packages in package-lock.json ([#3401](https://github.com/finos/architecture-as-code/issues/3401)) ([0c88167](https://github.com/finos/architecture-as-code/commit/0c881678d6115bcfed62ea18c77c5da8e9ec63a5))
* update vulnerable npm packages in package-lock.json ([#3427](https://github.com/finos/architecture-as-code/issues/3427)) ([3acf3c3](https://github.com/finos/architecture-as-code/commit/3acf3c3c4336645bf81523aa1347b9f37c765d61))
* update vulnerable npm packages in package-lock.json ([#3564](https://github.com/finos/architecture-as-code/issues/3564)) ([8bac0ba](https://github.com/finos/architecture-as-code/commit/8bac0ba7b5403ceb00879e0f2cf980f667b5ecc1))
* update vulnerable npm packages in package-lock.json ([#3578](https://github.com/finos/architecture-as-code/issues/3578)) ([5cb32e1](https://github.com/finos/architecture-as-code/commit/5cb32e167a72e1f4b65174631106400495a2e607))
* use the Quarkus JGit extension so native images build ([#3198](https://github.com/finos/architecture-as-code/issues/3198)) ([c8c2811](https://github.com/finos/architecture-as-code/commit/c8c2811d28e10c12d0bf96be9434398585bb7d0e))
* warn at startup that GitHub storage mode does not persist the audit trail ([#3382](https://github.com/finos/architecture-as-code/issues/3382)) ([ce4400c](https://github.com/finos/architecture-as-code/commit/ce4400c8e4292a6e893a6adeb620844e5977dcd3))
* write the type segment of a $id in lowercase ([#3355](https://github.com/finos/architecture-as-code/issues/3355)) ([9e288d1](https://github.com/finos/architecture-as-code/commit/9e288d1020b9d061afc356845068f0a62f2d9549))

### ⚡ Performance Improvements

* memoize visualiser node/edge components and cut hover re-allocations ([#3125](https://github.com/finos/architecture-as-code/issues/3125)) ([56a4e2a](https://github.com/finos/architecture-as-code/commit/56a4e2af897b69c3c15008f874e742b65ad9cbaf))

### 📚 Documentation

* ADRs for versioned artifact storage redesign ([#2884](https://github.com/finos/architecture-as-code/issues/2884)) ([#2907](https://github.com/finos/architecture-as-code/issues/2907)) ([ffcd80c](https://github.com/finos/architecture-as-code/commit/ffcd80c20be76c3973d18774ef811aa45f40c4cd))
* point test-config comments at the %test. block ([#2916](https://github.com/finos/architecture-as-code/issues/2916)) ([9b4e02c](https://github.com/finos/architecture-as-code/commit/9b4e02cffc6149ef14f5031018d9e19649f38eeb))
* propose extension runtime and security ADRs ([#3579](https://github.com/finos/architecture-as-code/issues/3579)) ([45a9df6](https://github.com/finos/architecture-as-code/commit/45a9df67baa9ccd2865053028c76c580bea4a9ee))
* propose extension UI, CLI and MCP ADRs ([#3580](https://github.com/finos/architecture-as-code/issues/3580)) ([45cd21e](https://github.com/finos/architecture-as-code/commit/45cd21e39c5e48c2d8330fc997cdc50168601cc7))

### ♻️ Code Refactoring

* consolidate requireNamespace into NamespaceStore default method ([#2959](https://github.com/finos/architecture-as-code/issues/2959)) ([497f934](https://github.com/finos/architecture-as-code/commit/497f93444a1e05118119493fb163db3989101640))
* drop the unused deleteDefaultLayout method ([150d9b6](https://github.com/finos/architecture-as-code/commit/150d9b61abbd4bda4516db8ec8ccfdf69fc7f1d4))
* memoise the useDefaultLayout result ([d36bc32](https://github.com/finos/architecture-as-code/commit/d36bc32523b70986c648ca3aea24f6fbc64715c0))
* migrate store hooks to useSyncExternalStore ([#2902](https://github.com/finos/architecture-as-code/issues/2902)) ([efdee7a](https://github.com/finos/architecture-as-code/commit/efdee7a673fb0c2d57d42f8ae64caddd2f37dc96))
* reuse ItemCard for ControlCard ([#2789](https://github.com/finos/architecture-as-code/issues/2789)) ([535f3fa](https://github.com/finos/architecture-as-code/commit/535f3fad14aa98b8930f8bdf8f096244141d9220))

