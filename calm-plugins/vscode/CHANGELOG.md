# Changelog

All notable changes to the CALM VS Code extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Odd minor versions (e.g. 0.9.x) are published as pre-releases.

## [0.9.16](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.15...vscode-v0.9.16) (2026-12-31)

### 🐛 Bug Fixes

* **vscode:** keep all node properties on drop, save and paste ([1075438](https://github.com/finos/architecture-as-code/commit/1075438ce0dec4336b0a2f22ec1fad998ca95d1d)), closes [#4301](https://github.com/finos/architecture-as-code/issues/4301)

### ♻️ Code Refactoring

* **vscode:** remove the unused controls-only drop ([4ea34f7](https://github.com/finos/architecture-as-code/commit/4ea34f7d9d8b1450cbd38b7f92ec6ddecca0c62c))
* **vscode:** share the check cancellation and test a pending check ([#4375](https://github.com/finos/architecture-as-code/issues/4375)) ([dea4a52](https://github.com/finos/architecture-as-code/commit/dea4a5233cd0bdbd16fe7a7bc7acf59bdd73fccd)), closes [#4304](https://github.com/finos/architecture-as-code/issues/4304)

## [0.9.15](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.14...vscode-v0.9.15) (2026-12-30)

### 🚀 Features

* **vscode:** change unique-ids and keep renames correct in CALM Canvas ([#4343](https://github.com/finos/architecture-as-code/issues/4343)) ([a0db308](https://github.com/finos/architecture-as-code/commit/a0db30877e191e0ab034f547be3c5de89781d1bc)), closes [#4336](https://github.com/finos/architecture-as-code/issues/4336) [#4291](https://github.com/finos/architecture-as-code/issues/4291) [#4340](https://github.com/finos/architecture-as-code/issues/4340) [#4292](https://github.com/finos/architecture-as-code/issues/4292) [#4286](https://github.com/finos/architecture-as-code/issues/4286) [#4342](https://github.com/finos/architecture-as-code/issues/4342)
* **vscode:** keep value types and undo steps right in CALM Canvas ([#4322](https://github.com/finos/architecture-as-code/issues/4322)) ([c366f35](https://github.com/finos/architecture-as-code/commit/c366f35767d6eba7eb45c841a719b7a7b139f37b)), closes [#4277](https://github.com/finos/architecture-as-code/issues/4277) [#4278](https://github.com/finos/architecture-as-code/issues/4278) [#4282](https://github.com/finos/architecture-as-code/issues/4282) [#4284](https://github.com/finos/architecture-as-code/issues/4284)
* **vscode:** one set of drag and drop rules in CALM Canvas ([#4353](https://github.com/finos/architecture-as-code/issues/4353)) ([77cfb17](https://github.com/finos/architecture-as-code/commit/77cfb1742bde5bfac7a93acaaaad5ae9ef7ad144)), closes [#4350](https://github.com/finos/architecture-as-code/issues/4350)

### 🐛 Bug Fixes

* **vscode:** answer a bad CALM Hub sign-in callback once ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** apply a single-line field on Enter in CALM Canvas ([#4338](https://github.com/finos/architecture-as-code/issues/4338)) ([ad6f4a9](https://github.com/finos/architecture-as-code/commit/ad6f4a99801d548d99d70e6ef4b43c87bcb1bf92)), closes [#4335](https://github.com/finos/architecture-as-code/issues/4335)
* **vscode:** check every requirement of a control ([#4321](https://github.com/finos/architecture-as-code/issues/4321)) ([232f86e](https://github.com/finos/architecture-as-code/commit/232f86e2c8f7d6e5658a003b56a6bb8eb03b5f44)), closes [#4293](https://github.com/finos/architecture-as-code/issues/4293)
* **vscode:** check flows when the document has no nodes ([#4351](https://github.com/finos/architecture-as-code/issues/4351)) ([198c278](https://github.com/finos/architecture-as-code/commit/198c2784e54404458e6cae6187d1fc0109617d11)), closes [#4306](https://github.com/finos/architecture-as-code/issues/4306)
* **vscode:** hold container members apart, keep the selection and fit the view in CALM Canvas ([#4349](https://github.com/finos/architecture-as-code/issues/4349)) ([3033add](https://github.com/finos/architecture-as-code/commit/3033addfe8d8d238ae618109d6165f573fdebe0c)), closes [#4305](https://github.com/finos/architecture-as-code/issues/4305) [#4302](https://github.com/finos/architecture-as-code/issues/4302) [#4348](https://github.com/finos/architecture-as-code/issues/4348)
* **vscode:** import what the drawing shows in CALM Canvas SVG import ([#4361](https://github.com/finos/architecture-as-code/issues/4361)) ([c8922b0](https://github.com/finos/architecture-as-code/commit/c8922b004c629e15de2e3e763e6e7cc4982a4b7e))
* **vscode:** keep linked files in the workspace folder ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** keep the drill history of the canvas in the extension ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** limit the size of a CALM bundle import ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** never replace the architecture on Apply Pattern in CALM Canvas ([#4334](https://github.com/finos/architecture-as-code/issues/4334)) ([aeb5c35](https://github.com/finos/architecture-as-code/commit/aeb5c35c27654bdb1b47c5e7fab4c8e79ff4cc9f)), closes [#4274](https://github.com/finos/architecture-as-code/issues/4274)
* **vscode:** refuse a redirect from CALM Hub, and stop a slow request ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** remove the references to what you delete in CALM Canvas ([#4345](https://github.com/finos/architecture-as-code/issues/4345)) ([0e51d0b](https://github.com/finos/architecture-as-code/commit/0e51d0b50e7d5c9737f22dc08e700a7c05c40aad)), closes [#4299](https://github.com/finos/architecture-as-code/issues/4299) [#4341](https://github.com/finos/architecture-as-code/issues/4341) [#4309](https://github.com/finos/architecture-as-code/issues/4309) [#4344](https://github.com/finos/architecture-as-code/issues/4344)
* **vscode:** save a pattern with a long name and show each error in CALM Canvas ([#4347](https://github.com/finos/architecture-as-code/issues/4347)) ([2145d97](https://github.com/finos/architecture-as-code/commit/2145d97bcc5b360e7d85c5c91a7757560c0540ac)), closes [#4337](https://github.com/finos/architecture-as-code/issues/4337)
* **vscode:** show only the interfaces of the selected node in CALM Canvas ([#4331](https://github.com/finos/architecture-as-code/issues/4331)) ([95ba7d8](https://github.com/finos/architecture-as-code/commit/95ba7d8ef88267323f41cba65df4b4b258de6cbf)), closes [#4329](https://github.com/finos/architecture-as-code/issues/4329)
* **vscode:** stop a CALM Canvas validation that takes too long ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))
* **vscode:** take the asset, schema and Hub connection settings from the user only ([c5afd14](https://github.com/finos/architecture-as-code/commit/c5afd143f87add14a10c6b6e60895caeea551e2f))

## [0.9.14](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.13...vscode-v0.9.14) (2026-12-28)

### 🐛 Bug Fixes

* **shared:** refuse a network path as a reference in a document ([2143e44](https://github.com/finos/architecture-as-code/commit/2143e446d9251f0041c3233827d11656f6446441))
* **vscode:** let only the user settings choose the CALM Hub ([bc6c4d6](https://github.com/finos/architecture-as-code/commit/bc6c4d66d57728ed030056f7a5b7af0a6de8f111))
* **vscode:** open a CALM file with missing or duplicate unique-ids as read-only ([#4315](https://github.com/finos/architecture-as-code/issues/4315)) ([6fec9f6](https://github.com/finos/architecture-as-code/commit/6fec9f6d43d90f8f21790cb3729df9e6217f600e)), closes [#4314](https://github.com/finos/architecture-as-code/issues/4314) [#4300](https://github.com/finos/architecture-as-code/issues/4300) [#4311](https://github.com/finos/architecture-as-code/issues/4311)
* **vscode:** refuse a network path as a pattern reference ([2143e44](https://github.com/finos/architecture-as-code/commit/2143e446d9251f0041c3233827d11656f6446441))

### 📚 Documentation

* **vscode:** say that only the user settings hold the CALM Hub URL ([bc6c4d6](https://github.com/finos/architecture-as-code/commit/bc6c4d66d57728ed030056f7a5b7af0a6de8f111))

## [0.9.13](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.12...vscode-v0.9.13) (2026-12-28)

### 🚀 Features

* **vscode:** make connects and interacts edits consistent on the canvas ([#4312](https://github.com/finos/architecture-as-code/issues/4312)) ([f0b9ea2](https://github.com/finos/architecture-as-code/commit/f0b9ea2e2109b176735c43096c8078cbf86513eb)), closes [#4272](https://github.com/finos/architecture-as-code/issues/4272)

### 🐛 Bug Fixes

* **vscode:** do not lose or misplace a CALM Canvas edit ([#4313](https://github.com/finos/architecture-as-code/issues/4313)) ([47bc0a6](https://github.com/finos/architecture-as-code/commit/47bc0a600a00dd279a7e0357facfc3f6720e450c)), closes [#4273](https://github.com/finos/architecture-as-code/issues/4273) [#4275](https://github.com/finos/architecture-as-code/issues/4275) [#4276](https://github.com/finos/architecture-as-code/issues/4276) [#4279](https://github.com/finos/architecture-as-code/issues/4279) [#4280](https://github.com/finos/architecture-as-code/issues/4280) [#4290](https://github.com/finos/architecture-as-code/issues/4290)
* **vscode:** give an item with no unique-id an ID that the file does not use ([1bebb8c](https://github.com/finos/architecture-as-code/commit/1bebb8c8ee00f4ca43faba2b5ef98d840fc74ba7))
* **vscode:** import a CALM bundle only into a new folder ([75794cf](https://github.com/finos/architecture-as-code/commit/75794cfce02efaeebd67af856546812c64ba525a))
* **vscode:** keep list metadata when custom metadata is edited ([9d1e172](https://github.com/finos/architecture-as-code/commit/9d1e172c99dc10d36d822ce67a03e73ed184376d))
* **vscode:** save a drawn line in the direction it was dragged ([#4271](https://github.com/finos/architecture-as-code/issues/4271)) ([a867c49](https://github.com/finos/architecture-as-code/commit/a867c49589b386eda038357d1132e3118716f039))

### 📚 Documentation

* **vscode:** say that a bundle import always makes a new folder ([75794cf](https://github.com/finos/architecture-as-code/commit/75794cfce02efaeebd67af856546812c64ba525a))

## [0.9.12](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.11...vscode-v0.9.12) (2026-12-27)

### 🚀 Features

* **vscode:** add a model tree with search and selection sync to CALM Canvas ([#4209](https://github.com/finos/architecture-as-code/issues/4209)) ([568ac9c](https://github.com/finos/architecture-as-code/commit/568ac9c844321945e378a15f0c1592e75aa3ad51)), closes [#3671](https://github.com/finos/architecture-as-code/issues/3671)
* **vscode:** keep the layout in array-form metadata ([e142591](https://github.com/finos/architecture-as-code/commit/e1425917e589f5f819ac8524ce80c1b6b4241ab6))
* **vscode:** write styles under metadata._style ([07a64d7](https://github.com/finos/architecture-as-code/commit/07a64d781f7ed3e783c59e7d34dd0b1fb1d9511d))

### 🐛 Bug Fixes

* **vscode:** keep links to Git data out of an exported bundle ([8ab166f](https://github.com/finos/architecture-as-code/commit/8ab166faf423cf205bfc1bd474534c135dd52477))
* **vscode:** keep list metadata on a relationship with no unique-id ([ba91773](https://github.com/finos/architecture-as-code/commit/ba91773c4ec1f10bf1fae27323cb2c5148f9b752))
* **vscode:** open a components pack on the first click ([#4261](https://github.com/finos/architecture-as-code/issues/4261)) ([6bbc59c](https://github.com/finos/architecture-as-code/commit/6bbc59c4c8851ff43e3bca7e9076ad3757e1bdfa)), closes [#4252](https://github.com/finos/architecture-as-code/issues/4252)
* **vscode:** open the canvas again after it is closed with no file tab ([#4225](https://github.com/finos/architecture-as-code/issues/4225)) ([5f61729](https://github.com/finos/architecture-as-code/commit/5f61729c26882aa192ae50b3a0a2652912056dfc))
* **vscode:** refuse a CALM bundle that contains a Git repository ([8ab166f](https://github.com/finos/architecture-as-code/commit/8ab166faf423cf205bfc1bd474534c135dd52477))
* **vscode:** save the file with Ctrl+S in CALM Canvas ([#4226](https://github.com/finos/architecture-as-code/issues/4226)) ([fd85ffd](https://github.com/finos/architecture-as-code/commit/fd85ffdec63ae27caceaca25c0500914ad1f06f2))
* **vscode:** select a line that crosses a container ([#4227](https://github.com/finos/architecture-as-code/issues/4227)) ([56a4b14](https://github.com/finos/architecture-as-code/commit/56a4b14fdeaf70fdb9008b0df3d432a4ee0aba8e))
* **vscode:** send the CALM Hub token only to the configured CALM Hub ([7c7374c](https://github.com/finos/architecture-as-code/commit/7c7374c107eb25af98b605a63bba745878fd5c61))

## [0.9.11](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.10...vscode-v0.9.11) (2026-12-24)

### 🚀 Features

* **calm-diagram:** draw each node type with the same card, icon and colour in the docs and CALM Hub ([#4138](https://github.com/finos/architecture-as-code/issues/4138)) ([687b520](https://github.com/finos/architecture-as-code/commit/687b5205db716d11559db5c885df30c47a0e0267))
* **vscode:** choose whether a node is part of its container or deployed in it ([7b95b9d](https://github.com/finos/architecture-as-code/commit/7b95b9d0b2769ab5069978201558c32632c6dcbd))
* **vscode:** find CALM files by content or glob, and restore the id hover ([#4188](https://github.com/finos/architecture-as-code/issues/4188)) ([5e0323b](https://github.com/finos/architecture-as-code/commit/5e0323be5d798b5ad945ed72ea97242e3ee08b30)), closes [#3678](https://github.com/finos/architecture-as-code/issues/3678) [#3677](https://github.com/finos/architecture-as-code/issues/3677)
* **vscode:** make a node a container when another node is dropped on it ([da71fd2](https://github.com/finos/architecture-as-code/commit/da71fd2f4017e3ae507e27aa893a36db0294403b))
* **vscode:** report CALM validation in the Problems panel ([#4191](https://github.com/finos/architecture-as-code/issues/4191)) ([31bbf33](https://github.com/finos/architecture-as-code/commit/31bbf33c1f4b4759bcaefb2bf39c60a0941002ef)), closes [#3670](https://github.com/finos/architecture-as-code/issues/3670)
* **vscode:** show where a dragged node will go, and the membership type ([ab92c32](https://github.com/finos/architecture-as-code/commit/ab92c32837f144acd3f4d1e9cc4cb51a87903078))
* **vscode:** take the schema release from the pattern a document names ([074ff01](https://github.com/finos/architecture-as-code/commit/074ff01ee5ca57b8be5efb82930a6feaf4fc1872))
* **vscode:** validate against local CALM schema folders ([#4154](https://github.com/finos/architecture-as-code/issues/4154)) ([f635b4d](https://github.com/finos/architecture-as-code/commit/f635b4de789cc14aee1f98014f482d7105a37176)), closes [#3675](https://github.com/finos/architecture-as-code/issues/3675)
* **vscode:** validate against the schema release a document declares ([d8ba288](https://github.com/finos/architecture-as-code/commit/d8ba2881b072b279089d3dc0eb18c1ffad60e303))

### 🐛 Bug Fixes

* **vscode:** do not offer a relationship type that deletes the relationship ([29d3673](https://github.com/finos/architecture-as-code/commit/29d36737b9ba4cde9c2d9998f54cf309cfb85805))
* **vscode:** draw architectures that have a container ([8003021](https://github.com/finos/architecture-as-code/commit/80030212986a927fdf5a115ed0c46dbb40c48b48))
* **vscode:** fix visual and editing glitches in CALM Canvas ([#4202](https://github.com/finos/architecture-as-code/issues/4202)) ([1c3d37b](https://github.com/finos/architecture-as-code/commit/1c3d37b743007998134159d023a35156a8cc82c2)), closes [#4190](https://github.com/finos/architecture-as-code/issues/4190)
* **vscode:** offer relationship protocols for the document's schema release ([bfcad37](https://github.com/finos/architecture-as-code/commit/bfcad37b4ceebf46849411cd2f19d51a5aa33160))
* **vscode:** refuse a canvas edit that makes a valid document fail the schema ([be155d3](https://github.com/finos/architecture-as-code/commit/be155d3827ae86741bbe0f5adc792da989a72cf3)), closes [#3549](https://github.com/finos/architecture-as-code/issues/3549)
* **vscode:** regenerate interface unique-ids when pasting a node ([#4187](https://github.com/finos/architecture-as-code/issues/4187)) ([57b0959](https://github.com/finos/architecture-as-code/commit/57b0959f002ac00ea9676a99e6ab173f78dfec62))
* **vscode:** show the label of a node that fits its label, and hide it only for a size the user set ([#4172](https://github.com/finos/architecture-as-code/issues/4172)) ([7197b23](https://github.com/finos/architecture-as-code/commit/7197b23845d1b5acee36926392948bb13c9752fa))
* **vscode:** stop the canvas writing architectures that fail the schema ([b10657a](https://github.com/finos/architecture-as-code/commit/b10657aaf64cee400c110d7b28b7a1ee39e556ea))

## [0.9.10](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.9...vscode-v0.9.10) (2026-12-17)

### 🚀 Features

* move the tools to CALM schema 1.4 ([#4072](https://github.com/finos/architecture-as-code/issues/4072)) ([314388f](https://github.com/finos/architecture-as-code/commit/314388f7af5481142c95b79f0dce87ed9dcdf990))
* **vscode:** compose canvas capabilities from optional feature modules ([#4118](https://github.com/finos/architecture-as-code/issues/4118)) ([b1c237f](https://github.com/finos/architecture-as-code/commit/b1c237f9dad943862b024b42ab156cc040d4d4fc))
* **vscode:** validate control config against the requirement schema ([#4000](https://github.com/finos/architecture-as-code/issues/4000)) ([12b0670](https://github.com/finos/architecture-as-code/commit/12b067026c988718507cd1efbb4d71fb18ba0376)), closes [#3548](https://github.com/finos/architecture-as-code/issues/3548)

## [0.9.9](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.8...vscode-v0.9.9) (2026-12-10)

### 🐛 Bug Fixes

* **vscode:** apply canvas edits one at a time ([#4038](https://github.com/finos/architecture-as-code/issues/4038)) ([f991327](https://github.com/finos/architecture-as-code/commit/f991327e557831e2443ee87bbf30220d4e8157ac))
* **vscode:** keep a resized container large enough for its children ([#4039](https://github.com/finos/architecture-as-code/issues/4039)) ([8edb43f](https://github.com/finos/architecture-as-code/commit/8edb43f161eccc1ee7680bf0d24f147316c72b56)), closes [#3623](https://github.com/finos/architecture-as-code/issues/3623)

## [0.9.8](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.7...vscode-v0.9.8) (2026-12-03)

### 🚀 Features

* **vscode:** adapt extension to string resource ids from CALM Hub ([#3843](https://github.com/finos/architecture-as-code/issues/3843)) ([f7068e9](https://github.com/finos/architecture-as-code/commit/f7068e9759ba89b2fb6170ac65502ed48e865a53))

### 🐛 Bug Fixes

* **vscode:** disambiguate same-stem Hub standards ([#3879](https://github.com/finos/architecture-as-code/issues/3879)) ([ad09743](https://github.com/finos/architecture-as-code/commit/ad09743a5e21abc3037fbdf246b97ca7e140a4b8))
* **vscode:** ignore mutating canvas shortcuts in readonly mode and text inputs ([#3891](https://github.com/finos/architecture-as-code/issues/3891)) ([1034faf](https://github.com/finos/architecture-as-code/commit/1034faf8e526c82561d43208711380863e409ffa)), closes [#3890](https://github.com/finos/architecture-as-code/issues/3890)

## [0.9.7](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.6...vscode-v0.9.7) (2026-11-19)

### 🚀 Features

* **vscode:** add clear canvas button, set editor layout and improve properties panel ([#3764](https://github.com/finos/architecture-as-code/issues/3764)) ([444f932](https://github.com/finos/architecture-as-code/commit/444f932c8eb289e5887a3abc205c51a6e3e75c7d))

### 🐛 Bug Fixes

* **vscode:** keep documents that have no nodes or relationships keys ([#3637](https://github.com/finos/architecture-as-code/issues/3637)) ([e4aa1c3](https://github.com/finos/architecture-as-code/commit/e4aa1c3c9aad3b25bb1e26846a2d3cf2de6d7018)), closes [#3633](https://github.com/finos/architecture-as-code/issues/3633)
* **vscode:** keep the data of each relationship in a connects pair ([#3567](https://github.com/finos/architecture-as-code/issues/3567)) ([bb61dc2](https://github.com/finos/architecture-as-code/commit/bb61dc29161cfa95146a8a698d74fee55841e361)), closes [#3519](https://github.com/finos/architecture-as-code/issues/3519)

## [0.9.6](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.5...vscode-v0.9.6) (2026-11-11)

### 🚀 Features

* **calm-diagram:** move the docs diagram embed out of calm-studio ([#3636](https://github.com/finos/architecture-as-code/issues/3636)) ([41f97fe](https://github.com/finos/architecture-as-code/commit/41f97fee1ae73d66d8b8632f9e2aa82893978378)), closes [#3526](https://github.com/finos/architecture-as-code/issues/3526)

### 🐛 Bug Fixes

* **vscode:** keep every container of a node with several parents ([#3574](https://github.com/finos/architecture-as-code/issues/3574)) ([fa23bf8](https://github.com/finos/architecture-as-code/commit/fa23bf8a35c16bdb86256bee9d7b745197034976)), closes [#3571](https://github.com/finos/architecture-as-code/issues/3571)
* **vscode:** keep fields the canvas does not edit ([#3566](https://github.com/finos/architecture-as-code/issues/3566)) ([f74995b](https://github.com/finos/architecture-as-code/commit/f74995ba602142bef8dec361f4c4cc1afd618389)), closes [#3518](https://github.com/finos/architecture-as-code/issues/3518)
* **vscode:** open detailed-architecture child document on drill-in ([#3657](https://github.com/finos/architecture-as-code/issues/3657)) ([0501da2](https://github.com/finos/architecture-as-code/commit/0501da284ee3ee20f675196c4cb961b4c5fde6f9)), closes [#3654](https://github.com/finos/architecture-as-code/issues/3654)

## [0.9.5](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.4...vscode-v0.9.5) (2026-11-08)

### 🐛 Bug Fixes

* **vscode,hub-ui:** remove organisation-specific content ([#3551](https://github.com/finos/architecture-as-code/issues/3551)) ([#3596](https://github.com/finos/architecture-as-code/issues/3596)) ([d0b994e](https://github.com/finos/architecture-as-code/commit/d0b994ebabc7a14cb4820fafbde49ec9d81731e7))

## [0.9.4](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.3...vscode-v0.9.4) (2026-11-05)

### 🐛 Bug Fixes

* unify node style metadata key on standard-node-style ([#3587](https://github.com/finos/architecture-as-code/issues/3587)) ([03f31f3](https://github.com/finos/architecture-as-code/commit/03f31f376ebcadcf2b2a7a95e0180bde748dc9f1))
* **vscode:** add a Standard's controls to the target node on drop ([#3568](https://github.com/finos/architecture-as-code/issues/3568)) ([4fb8363](https://github.com/finos/architecture-as-code/commit/4fb8363a4a3eae8712ba43c5421244f01f3c3402))
* **vscode:** remove the Solution concept from CALM Canvas ([#3545](https://github.com/finos/architecture-as-code/issues/3545)) ([#3594](https://github.com/finos/architecture-as-code/issues/3594)) ([753a41c](https://github.com/finos/architecture-as-code/commit/753a41ccdb41fd81b7628eff50d14c82ce7359e6))

## [0.9.3](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.2...vscode-v0.9.3) (2026-10-28)

### 🚀 Features

* **vscode:** resolve standard nodes during pattern instantiation ([#3536](https://github.com/finos/architecture-as-code/issues/3536)) ([2e80ecb](https://github.com/finos/architecture-as-code/commit/2e80ecb681687b9ed090c2a9f4679b7f77b0f714)), closes [#3535](https://github.com/finos/architecture-as-code/issues/3535)

### 🐛 Bug Fixes

* **vscode:** forget the Hub URL in the status bar when it is cleared ([#3530](https://github.com/finos/architecture-as-code/issues/3530)) ([418e3d8](https://github.com/finos/architecture-as-code/commit/418e3d8e0d45422238bc5d4d8048bcc4bdfb7dc0))
* **vscode:** keep the saved Hub URL when you disconnect ([#3516](https://github.com/finos/architecture-as-code/issues/3516)) ([64b3b5d](https://github.com/finos/architecture-as-code/commit/64b3b5d35986b5c785d0ebeb74aeeb5cdaed1b65))
* **vscode:** remove legacy template, solution, standard, and guideline file suffixes ([#3553](https://github.com/finos/architecture-as-code/issues/3553)) ([4c6bab1](https://github.com/finos/architecture-as-code/commit/4c6bab16bd6d25ead7407ca188af8d0cdcaad283))
* **vscode:** show every namespace as selected when the selection is empty ([#3521](https://github.com/finos/architecture-as-code/issues/3521)) ([d204dbe](https://github.com/finos/architecture-as-code/commit/d204dbe3e6cd7ef2a3330caee5ddd2856dea4d22))

## [0.9.2](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.1...vscode-v0.9.2) (2026-10-26)

### ♻️ Code Refactoring

* **vscode:** fix React Compiler lint errors and enable the rules ([#3497](https://github.com/finos/architecture-as-code/issues/3497)) ([bb54177](https://github.com/finos/architecture-as-code/commit/bb5417785ab59f789e379ddd090e8daf475c497e)), closes [#3478](https://github.com/finos/architecture-as-code/issues/3478)

## [0.9.1](https://github.com/finos/architecture-as-code/compare/vscode-v0.9.0...vscode-v0.9.1) (2026-10-26)

### 🚀 Features

* **calm-models:** model the CALM decorator ([#3458](https://github.com/finos/architecture-as-code/issues/3458)) ([d9489e5](https://github.com/finos/architecture-as-code/commit/d9489e591aac21a54b92aa4e8737d5ad329cbff3))
* **shared:** add CURIE resolver chain and --assets-path for validate ([#3287](https://github.com/finos/architecture-as-code/issues/3287)) ([c32042f](https://github.com/finos/architecture-as-code/commit/c32042f731b554670908ec4adb59e3d7f6028397))
* **vscode plugin:** Address Rveview Comments ([d49e1c4](https://github.com/finos/architecture-as-code/commit/d49e1c450c1436d2b5a783a6e818e3c7295b4559))
* **vscode-plugin:** bug fix requirment url to be shown for free text controls ([#3000](https://github.com/finos/architecture-as-code/issues/3000)) ([86113ec](https://github.com/finos/architecture-as-code/commit/86113ec509c5c16f6600afcc7ff874ba4382489a))
* **vscode:** CALM Canvas VS Code Plugin - CALM Hub Integration ([#3376](https://github.com/finos/architecture-as-code/issues/3376)) ([4f26674](https://github.com/finos/architecture-as-code/commit/4f26674bb71eebd1bc2d055e3930694a296d35cc))
* **vscode:** import SVG diagrams as CALM architecture ([2b7f00e](https://github.com/finos/architecture-as-code/commit/2b7f00e337f86ce05a01c12d6a41f578fd0217ed))
* **vscode:** import SVG to calm json file ([249b2f1](https://github.com/finos/architecture-as-code/commit/249b2f1331b7c209b4e3e2bb0d1e0d88116a183e))
* **vscode:** replace standards/guidelines with structured controls system ([#3375](https://github.com/finos/architecture-as-code/issues/3375)) ([8d90242](https://github.com/finos/architecture-as-code/commit/8d90242a33d9c5f2cf4565144cc35cde4d10139d))
* **vscode:** resize VS Code Calm Canvas Icon ([#3498](https://github.com/finos/architecture-as-code/issues/3498)) ([6a44394](https://github.com/finos/architecture-as-code/commit/6a4439403db37ae6280bfc4376c103ce3e6ff411))
* **vscode:** write new documents with the release of @finos/calm-schema ([#3438](https://github.com/finos/architecture-as-code/issues/3438)) ([5ed1462](https://github.com/finos/architecture-as-code/commit/5ed1462d50effbabf9c2de6f9ea9b77e77e5119e))

### 🐛 Bug Fixes

* **vscode:** address medium and low SVG import review items ([172df33](https://github.com/finos/architecture-as-code/commit/172df330f1b8bba505537d9197e0cd6971de707c))
* **vscode:** address PR [#3003](https://github.com/finos/architecture-as-code/issues/3003) review feedback for SVG import ([ab246c0](https://github.com/finos/architecture-as-code/commit/ab246c025d046bebcfe8bba6161ae22bfe4080d7))
* **vscode:** address review feedback on PR [#3374](https://github.com/finos/architecture-as-code/issues/3374) ([8c48be2](https://github.com/finos/architecture-as-code/commit/8c48be2e403369d4ab0012c87aee27cadd564698))
* **vscode:** build relationships that name the nodes the picker built ([#3113](https://github.com/finos/architecture-as-code/issues/3113)) ([431e853](https://github.com/finos/architecture-as-code/commit/431e853f97f265ee161e582058300dadc4de4ff4))
* **vscode:** keep canvas container outlines visible ([#3364](https://github.com/finos/architecture-as-code/issues/3364)) ([4e20f6c](https://github.com/finos/architecture-as-code/commit/4e20f6cf783497806782a1764c17ed6769cb752e))
* **vscode:** merge SVG import review fixes from feat/import-svg-to-calm ([06a240b](https://github.com/finos/architecture-as-code/commit/06a240b8024cc8c588792113bc61189825a20438)), closes [#3003](https://github.com/finos/architecture-as-code/issues/3003)
* **vscode:** resolve merge conflict in drawio-parser lenient decode ([c65ebd3](https://github.com/finos/architecture-as-code/commit/c65ebd34cc1703c91fba25c86454722858b00a07))
* **vscode:** use theme colours for canvas edges ([#3359](https://github.com/finos/architecture-as-code/issues/3359)) ([9e507cb](https://github.com/finos/architecture-as-code/commit/9e507cb5d381927ed7eafdfd4745ceb556d1a128))
* **vscode:** use theme colours for canvas nodes and handles ([#3361](https://github.com/finos/architecture-as-code/issues/3361)) ([796dd34](https://github.com/finos/architecture-as-code/commit/796dd34cda0e05a621b1223375760802184c3364))
* **vscode:** use theme colours for the canvas minimap ([#3358](https://github.com/finos/architecture-as-code/issues/3358)) ([3519156](https://github.com/finos/architecture-as-code/commit/3519156f3fc75304ec5cc1dda0f122627e2f46f8))
* **vscode:** use theme colours for the canvas toolbar and panels ([#3362](https://github.com/finos/architecture-as-code/issues/3362)) ([f6abd1c](https://github.com/finos/architecture-as-code/commit/f6abd1c66e19a89c751c01a98a7b6238564f3df9))
* **vscode:** use theme colours in the canvas preview ([#3331](https://github.com/finos/architecture-as-code/issues/3331)) ([afd0752](https://github.com/finos/architecture-as-code/commit/afd07523ae3de71c3aa98289a292136a2d9b7c91))

### 📚 Documentation

* **vscode:** update CALM Canvas contributor and user guides ([#3237](https://github.com/finos/architecture-as-code/issues/3237)) ([c2e1203](https://github.com/finos/architecture-as-code/commit/c2e120366a06a73c25c24ae12fdc315bc09329c0))

### ♻️ Code Refactoring

* **vscode:** point canvas theme colours at the canvas.css tokens ([#3363](https://github.com/finos/architecture-as-code/issues/3363)) ([56f10df](https://github.com/finos/architecture-as-code/commit/56f10df271b71a55f48186ab009122ebd252cfab))
* **vscode:** remove the dead pattern-doc builder ([#3449](https://github.com/finos/architecture-as-code/issues/3449)) ([031037d](https://github.com/finos/architecture-as-code/commit/031037d6aaa80f6c6fa1a530aea7cdbbf701d503))
* **vscode:** rename extensions/ to packs/ ([#3212](https://github.com/finos/architecture-as-code/issues/3212)) ([d389a56](https://github.com/finos/architecture-as-code/commit/d389a56bbe20325583ceb38262c7a398f1c9101f))
* **vscode:** rename extensions/ to packs/, add definition-id, simplify patterns ([c43276b](https://github.com/finos/architecture-as-code/commit/c43276b998be5c24a0a786537da4841594c9f1e8))

## [0.9.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.6.0...vscode-v0.9.0) (2026-08-10)

### 🚀 Features

* **cli:** add --export-diagrams flag to render mermaid diagrams via local browser ([#2634](https://github.com/finos/architecture-as-code/issues/2634)) ([dd3dec5](https://github.com/finos/architecture-as-code/commit/dd3dec5e700732f90d3a14b14cb07e98f2b7f863))
* **docs:** comprehensive VS Code docs ([#2532](https://github.com/finos/architecture-as-code/issues/2532)) ([a5225d3](https://github.com/finos/architecture-as-code/commit/a5225d3239f01a23ac2f8a148ecb28ef08014765)), closes [#2531](https://github.com/finos/architecture-as-code/issues/2531)
* **vscode:** [#2869](https://github.com/finos/architecture-as-code/issues/2869) plugin updates ([#2912](https://github.com/finos/architecture-as-code/issues/2912)) ([56b6111](https://github.com/finos/architecture-as-code/commit/56b6111a8ac15e304cf2094511b3baf21d363c8a))
* **vscode:** automated screenshot generation for documentation ([#2530](https://github.com/finos/architecture-as-code/issues/2530)) ([e0c92db](https://github.com/finos/architecture-as-code/commit/e0c92dbc1a8a52f60f34e198a460c9eb3f09b050)), closes [#2529](https://github.com/finos/architecture-as-code/issues/2529)
* **vscode:** export diagrams as SVG/PNG from the Docify preview panel ([#2675](https://github.com/finos/architecture-as-code/issues/2675)) ([d8f7c95](https://github.com/finos/architecture-as-code/commit/d8f7c957842e2b3f782a5579810fb3f88f5801ed))

## [0.6.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.5.0...vscode-v0.6.0) (2026-04-28)

### 🐛 Bug Fixes

* resolve dependabot security vulnerabilities ([#2275](https://github.com/finos/architecture-as-code/issues/2275)) ([a04c51f](https://github.com/finos/architecture-as-code/commit/a04c51f0b992869b552008d89c885e83a5bb5c30))
* **vscode:** blank preview panel on VSCode 1.116 ([#2361](https://github.com/finos/architecture-as-code/issues/2361)) ([#2372](https://github.com/finos/architecture-as-code/issues/2372)) ([9142b16](https://github.com/finos/architecture-as-code/commit/9142b1647028a5da0ae694ff06e11e2474e65ce3))

## [0.5.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.4.3...vscode-v0.5.0) (2026-02-16)

### 🚀 Features

* **vscode:** add navigable timeline in TreeView ([619ed17](https://github.com/finos/architecture-as-code/commit/619ed17983ae8aa64c876116dc73ac659480f050))
* **vscode:** add support for timeline validation ([5e14f30](https://github.com/finos/architecture-as-code/commit/5e14f30069fecc3ba06d65248ef0ddfd33a065a4))
* **widgets,vscode:** choice of elk and dagre layout engines for block-architecture visualisation ([#2117](https://github.com/finos/architecture-as-code/issues/2117)) ([049de6f](https://github.com/finos/architecture-as-code/commit/049de6fe13bc17f3eb303a74e8d38dabc72ee1de))

### 🐛 Bug Fixes

* **shared,vscode:** correct signature of validate method ([f372336](https://github.com/finos/architecture-as-code/commit/f3723368469bbedaf7a40c240f7700e5ee131c59))
* **shared:** make tests applicable to all schema versions ([e34e4a3](https://github.com/finos/architecture-as-code/commit/e34e4a3ecdc54ab74c1a92ee8993c5c11d70b0c5))
* **vscode:** address copilot review feedback for timeline feature ([a78174e](https://github.com/finos/architecture-as-code/commit/a78174e87c94436c0e7ce2d70a49d2987ca13ff5))
* **vscode:** correct focusing for all  relationship types and increase test coverage ([#2113](https://github.com/finos/architecture-as-code/issues/2113)) ([65be0a1](https://github.com/finos/architecture-as-code/commit/65be0a1d3f61c5672301cebfcbe88343c0b64972))
* **vscode:** fix duplicate test ([b263f3f](https://github.com/finos/architecture-as-code/commit/b263f3fa9b44e5f5caf0181574f4100f5461fc9d))
* **vscode:** Fix visualization of the timeline so no need for pin ([aa353e6](https://github.com/finos/architecture-as-code/commit/aa353e6ce520b804041b0897394b504314aeba14))
* **vscode:** make tests applicable to all schema versions ([06e032d](https://github.com/finos/architecture-as-code/commit/06e032d57539ead2a39b45a31ed70c99a0824120))

## [0.4.3](https://github.com/finos/architecture-as-code/compare/vscode-v0.4.0...vscode-v0.4.3) (2026-01-29)

### 🐛 Bug Fixes

* **calm-widgets:** render primitive arrays inline with comma separator list for for MDX compatibility ([#2080](https://github.com/finos/architecture-as-code/issues/2080)) ([#2082](https://github.com/finos/architecture-as-code/issues/2082)) ([25eee61](https://github.com/finos/architecture-as-code/commit/25eee61bedfba3502bcf9916bf7979cf8dc568a2))
* **vscode:** refine `isKnownCalmSchema` mock's URL validation regex ([#2076](https://github.com/finos/architecture-as-code/issues/2076)) ([a0e686a](https://github.com/finos/architecture-as-code/commit/a0e686a479e63a6982b1a658dfd7cc1b951f48c9))

### 📚 Documentation

* **vscode:** README remove status paragraph, add theme setting; Extension rename to CALM ([#2081](https://github.com/finos/architecture-as-code/issues/2081)) ([af20ec2](https://github.com/finos/architecture-as-code/commit/af20ec20d38d92bb45157856ff6aef2b5d935900))
* **vscode:** rename plugin to 'CALM Tools', as 'calm' is taken ([#2085](https://github.com/finos/architecture-as-code/issues/2085)) ([7f5892d](https://github.com/finos/architecture-as-code/commit/7f5892d58539a869c1d9bf9620193d4fe4316c33))

## [0.4.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.3.0...vscode-v0.4.0) (2026-01-26)

### 🚀 Features

* **calm-plugins:** create website command from vscode extension ([#2061](https://github.com/finos/architecture-as-code/issues/2061)) ([ef7dd26](https://github.com/finos/architecture-as-code/commit/ef7dd26e39e817584e563879c1a5aaaa7f143035))
* **theme:** add high-contrast light and dark themes, update related documentation and tests ([fcb4f72](https://github.com/finos/architecture-as-code/commit/fcb4f7217fd6968ee98f7443f1bb4d3ffc5ccf8f))
* **vscode:** add content-based CALM document detection with bundled schemas ([a5e3e32](https://github.com/finos/architecture-as-code/commit/a5e3e325c47eab886cb0c52e1a02a147dab3afb4))
* **vscode:** add debouncing and version tracking to prevent redundant validations ([6fcbc97](https://github.com/finos/architecture-as-code/commit/6fcbc973b6116744b6e46c0dd580f7b4c22ba7ea))
* **vscode:** add validation service for CALM documents ([a3bbc86](https://github.com/finos/architecture-as-code/commit/a3bbc86d659232cd682534a3a2693db3b95333ab))
* **vscode:** bump version number ([20595fe](https://github.com/finos/architecture-as-code/commit/20595fe387ca003a2f062caa138dd192468f471b))
* **vscode:** handle theme and widget option selection in templates in live docify mode ([d5f584e](https://github.com/finos/architecture-as-code/commit/d5f584ee717b8456d3e83ca33080f753fd25c18e))
* **vscode:** theme support in vscode extension ([3267f58](https://github.com/finos/architecture-as-code/commit/3267f58efef04c7b8f315553b03e09e1f4128ad1))
* **vscode:** theme support in vscode extension - fix changing theme ([a96e00e](https://github.com/finos/architecture-as-code/commit/a96e00ea983ec4f2e2f1e36db08fe7f3a658f3d0))
* **vscode:** validate CALM documents when opened ([3830dc6](https://github.com/finos/architecture-as-code/commit/3830dc6647371c7bcf5019ecff8d59d35e76b163))

### 🐛 Bug Fixes

* **cli:** remove unused ValidationOutcome import ([feec778](https://github.com/finos/architecture-as-code/commit/feec7788ff61692978399396645be051694a4e53))
* **shared:** add tests ([848a8e6](https://github.com/finos/architecture-as-code/commit/848a8e62d8fbe16823aa0b895fbfadae9ddbe2ac))
* **shared:** address review comments ([be86952](https://github.com/finos/architecture-as-code/commit/be8695221b8f85569db23cde8b868e88857d0545))
* **vscode:** await schema registry initialization before validating documents ([f12931b](https://github.com/finos/architecture-as-code/commit/f12931be89d1d7b6cf74b8b762e09f8aaf67a86b))
* **vscode:** clear diagnostics when editor tab is closed ([8dfc431](https://github.com/finos/architecture-as-code/commit/8dfc4319f7b6c81237c3b211996d381021f2f307))
* **vscode:** improve JSON path location finding for diagnostics ([4b0beb5](https://github.com/finos/architecture-as-code/commit/4b0beb58259551e3d534995380415d212c344651))
* **vscode:** revalidate when editor tab becomes active ([b5483b3](https://github.com/finos/architecture-as-code/commit/b5483b3af46decde32e1f0680a20768152e83d7e))
* **vscode:** use @stoplight/json for precise diagnostic line numbers ([359b2c2](https://github.com/finos/architecture-as-code/commit/359b2c22c9c75e90d35bf5de36dba4ae02e91ae7))

### ♻️ Code Refactoring

* **vscode:** remove duplicate findPathInDocument logic ([8a67ee4](https://github.com/finos/architecture-as-code/commit/8a67ee40b3d3e237551cf2b4c05205ba569ae673))
* **vscode:** remove redundant null coalescing operators ([6b3ab12](https://github.com/finos/architecture-as-code/commit/6b3ab125f32dbd9a373b7a80e85a9c7ac435dc42))
* **vscode:** replace custom copy-calm-schemas script with copyfiles package ([81f859b](https://github.com/finos/architecture-as-code/commit/81f859bca709fa65785ef05f635d196f3a97e6b9))

## [0.3.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.2.0...vscode-v0.3.0) (2026-01-12)

### 🚀 Features

* Implement multi-document navigation and refactor document loader ([af7e8d4](https://github.com/finos/architecture-as-code/commit/af7e8d4d592ee94333ee7404b11485865fa7ff8f))

### 🐛 Bug Fixes

* **vscode:** display 'interacts' relationships in the relationships tree view ([#1982](https://github.com/finos/architecture-as-code/issues/1982)) ([8e51136](https://github.com/finos/architecture-as-code/commit/8e51136e4655384af4f5697c0e8ac4094f27fada))

### ♻️ Code Refactoring

* **calm-plugins:** front-matter now part of core docify ([7c2fa91](https://github.com/finos/architecture-as-code/commit/7c2fa9128289a2d940329f96f25bfde024cb4f17))
* **vscode:** flatten nested conditionals with guard clauses in selection-service ([0104388](https://github.com/finos/architecture-as-code/commit/0104388126d04cc0816d2f2e44052e9dd1381cb1))

## [0.2.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.1.0...vscode-v0.2.0) (2025-12-19)

### 🚀 Features

* **calm-widgets:** Add support for rendering additional properties ([b43ae59](https://github.com/finos/architecture-as-code/commit/b43ae59568e54e3d040a39382fd03e316ab0c2a2))

### 🐛 Bug Fixes

* **vscode:** Route widget debug logs to log.debug for proper filtering ([95a49f8](https://github.com/finos/architecture-as-code/commit/95a49f8954c6b4bd3814a93ede94996bc05d34f2))

## [0.1.0](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.13...vscode-v0.1.0) (2025-12-12)

### 🚀 Features

* **vscode:** Update VSCode extension to 0.1.0 and non-experimental status ([411f5f2](https://github.com/finos/architecture-as-code/commit/411f5f2380e963fd2772aee2edc8e897a21be8bd))

## [0.0.13](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.12...vscode-v0.0.13) (2025-12-08)

### 🚀 Features

* **vscode-plugin:** add calm-vscode-plugin version 0.0.13 ([e84ecb5](https://github.com/finos/architecture-as-code/commit/e84ecb5691eacbf54a0960c4bee52bfd45ad6e2c))

### 🐛 Bug Fixes

* **vscode:** enhance elementId handling in openPreview command ([231a461](https://github.com/finos/architecture-as-code/commit/231a461e7c33165af138526214cad5771aaf3854))

### ⚡ Performance Improvements

* **vscode:** Performance and stability improvements ([7dcadee](https://github.com/finos/architecture-as-code/commit/7dcadee7c6fbdc18dc553e3ce5c8fb57f619729f))

## [0.0.12](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.9...vscode-v0.0.12) (2025-12-05)

### 🐛 Bug Fixes

* **calm-widgets:** escape special characters in Mermaid text labels ([#1918](https://github.com/finos/architecture-as-code/issues/1918)) ([49ccc5d](https://github.com/finos/architecture-as-code/commit/49ccc5d7495355ad139d3e0002d4f31022255810))
* upgrade vsce to @vscode/vsce to fix xml2js vulnerability ([#1870](https://github.com/finos/architecture-as-code/issues/1870)) ([9877549](https://github.com/finos/architecture-as-code/commit/987754943fe5ec6b1579897a82f78c26198ef694))
* **vscode:** preview panel can now reopen after being closed ([#1917](https://github.com/finos/architecture-as-code/issues/1917)) ([b0249db](https://github.com/finos/architecture-as-code/commit/b0249dbf3cab0778077461e242fec1d55c0eb33d))

## [0.0.9](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.8...vscode-v0.0.9) (2025-11-17)

### 🐛 Bug Fixes

* **calm-widgets:** update mermaid ID handling and sanitize identifier… ([#1807](https://github.com/finos/architecture-as-code/issues/1807)) ([b1d22a7](https://github.com/finos/architecture-as-code/commit/b1d22a70d531984bfb691033fec593b205acd5b5))

## [0.0.8](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.7...vscode-v0.0.8) (2025-11-07)

### 🚀 Features

* **vscode:** add clickable nodes and edges in Mermaid diagrams, implement home button functionality ([c49b759](https://github.com/finos/architecture-as-code/commit/c49b7594e5b9671381ac8928b0a392a332eeec3d))

### ♻️ Code Refactoring

* **vscode:** add refreshAll command and improve tab refresh logic ([17b5116](https://github.com/finos/architecture-as-code/commit/17b51165af2b87abc7052ffc322a9d131cc69633))
* **vscode:** remove unnecessary semicolons and improve code consistency in DocifyTabView ([22a576e](https://github.com/finos/architecture-as-code/commit/22a576e12cbd14f6da5eecc52368db19a3fec5b5))
* **vscode:** update TabsViewModel and TabsView to use explicit types for better clarity ([5376759](https://github.com/finos/architecture-as-code/commit/53767592e57b083cbcecdff3cf265dc72d16f60f))

## [0.0.7](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.6...vscode-v0.0.7) (2025-10-31)

### 🚀 Features

* **vscode:** add pan and zoom controls for Mermaid diagrams and update styles ([#1771](https://github.com/finos/architecture-as-code/issues/1771)) ([e09143b](https://github.com/finos/architecture-as-code/commit/e09143bf6ba3a3d4c6b86c925310e56db3198796))

## [0.0.6](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.5...vscode-v0.0.6) (2025-10-16)

### 🐛 Bug Fixes

* **vscode:** apply changes for copilot feedback ([63cc6ef](https://github.com/finos/architecture-as-code/commit/63cc6ef106e26b5fac5e9bd094f4ca666185a85d))
* **vscode:** Remove auto open on CALM Preview and fix a bunch of bugs, resolves [#1690](https://github.com/finos/architecture-as-code/issues/1690) ([8768950](https://github.com/finos/architecture-as-code/commit/87689506d2f711058460f4b391d3949968654338))

## [0.0.5](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.4...vscode-v0.0.5) (2025-10-08)

### 🐛 Bug Fixes

* **vscode:** Add ability to render images in CALM Preview ([#1694](https://github.com/finos/architecture-as-code/issues/1694)) ([aa3a87d](https://github.com/finos/architecture-as-code/commit/aa3a87d845350b3dcd2c6b7710871d56ff61e3f5))

### 📚 Documentation

* **calm-plugin:** Add lead maintainer section for the vscode plugin ([#1668](https://github.com/finos/architecture-as-code/issues/1668)) ([381f143](https://github.com/finos/architecture-as-code/commit/381f14375fa024e3126c1447a5c507fd5cbb1dec))

## [0.0.4](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.3...vscode-v0.0.4) (2025-09-30)

* No user-facing changes to the extension.

## [0.0.3](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.2...vscode-v0.0.3) (2025-09-30)

### 📚 Documentation

* **calm_plugins:** Fixing images as vscode marketplace requires https urls ([#1663](https://github.com/finos/architecture-as-code/issues/1663)) ([fa06519](https://github.com/finos/architecture-as-code/commit/fa06519a54237049b6c6f37b8102cd34df04da5e))

## [0.0.2](https://github.com/finos/architecture-as-code/compare/vscode-v0.0.1...vscode-v0.0.2) (2025-09-30)

### 📚 Documentation

* **calm_plugins:** Cleanup marketplace documentation entry ([#1660](https://github.com/finos/architecture-as-code/issues/1660)) ([d0852be](https://github.com/finos/architecture-as-code/commit/d0852be3b9c64291b94b0f6a409fb14409aa25d9))

## 0.0.1 (2025-09-29)

### 🚀 Features

* **calm-plugins:** Leverage docify ([c905b94](https://github.com/finos/architecture-as-code/commit/c905b94ffc95cafe5e0d6c13a6faca3807bd6620))

### 🐛 Bug Fixes

* **calm-plugins:** change publisher to FINOS ([#1658](https://github.com/finos/architecture-as-code/issues/1658)) ([518c253](https://github.com/finos/architecture-as-code/commit/518c253ccac87f2838b26f2bc1e1fa9696f47b59))

### 📚 Documentation

* **calm-plugins:** update README.md ([2cefff4](https://github.com/finos/architecture-as-code/commit/2cefff4ec3d468ae7344a88829a48aa1fa394e09))
* **calm-plugins:** update README.md on how to build the .vsix file ([e6d08fd](https://github.com/finos/architecture-as-code/commit/e6d08fd73e942d1615586b4932ac77f6ea2cc97f))

### ♻️ Code Refactoring

* **calm-plugins:** create state store ([7481a55](https://github.com/finos/architecture-as-code/commit/7481a55ef5594dcca86e84698fb27f74933f0e8c))
* **calm-plugins:** make mvvm for webview ([c2ec170](https://github.com/finos/architecture-as-code/commit/c2ec1709587f275e7a2be7b0556e9af5309247c4))
