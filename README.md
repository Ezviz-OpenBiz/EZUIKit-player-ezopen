# EZUIKit-player-ezopen

该项目用来存储 ezuikit 播放器 ezopen 相关的 npm 包。

## Use

包都存储在 `packages` 下， 仅需要改 `packages` 下的文件， 其他文件不要动

| 目录 | npm 包 | 说明 |
| --- | --- | --- |
| `packages/ezopen` | `@ezuikit/player-ezopen` | ezopen 协议播放器 |
| `packages/base` | `@ezuikit/player-base` | 播放器基类（后续添加） |
| `packages/download` | `@ezuikit/player-download` | 码流下载库（后续添加） |
| `packages/record` | `@ezuikit/player-plugin-record` | 码流本地录制插件（后续添加） |
| `packages/io` | `@ezuikit/stream-io` | 取流层（后续添加） |

## npm publish

npm 包的发布仅需要打一个 git tag 然后提交， github actions 的 release.yml 会自动发布变动包。

注意： 新的 npm 包需要在 npm 包的设置中配置 github actions

注意： 新的 npm 包需要在 npm 包的设置中配置 github actions

注意： 新的 npm 包需要在 npm 包的设置中配置 github actions
