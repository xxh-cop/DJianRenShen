# T17 生产构建与备份清单

- 构建日期：2026-12-19
- 构建命令：`npm run release-check -- --strict`（内含 `npm run build`；tsc + vite 8.4.0）
- 构建版本：`v1.0.0`（可回退标签）
- 备份归档（本地、已 gitignore）：`dist-backup/dkey-life-v1.0.0-dist.zip`
- 归档大小：14.54 MB
- 归档 SHA-256：`57F4FE7C34512C78D52A5BA59388F9209780ABF249EBB576E127459CECBAA905`

## 主要产物

| 文件 | 大小 | SHA-256 |
| --- | ---: | --- |
| `dist/assets/index-FY8aQGVq.js` | 1745.3 KB（gzip 490.8 KB） | `5F2D81D0CDA6FA9D923922F8C1835AA8358D3A84685C70C4094FECFB2EF0D09D` |
| `dist/assets/Report-BcK_I9f1.js`（动态加载） | 35.6 KB（gzip 12.5 KB） | `927B3714941766BFCDD3363D499FEFC1981DDEDC83246838359EF6D3D54FC366` |
| `dist/assets/html2canvas-CErFnHsO.js`（动态加载） | 194.6 KB（gzip 46.5 KB） | `25CBE613878DDB6C77F4ED1C9323194FE7CBD40A97ED1D7CFD825A00117E2D9B` |
| `dist/assets/index-BysAie3H.css` | 33.7 KB（gzip 7.5 KB） | — |
| `dist/` 总计 | 16.54 MB（16935.1 KB） | — |

## 检查结果

- `npm run validate`：0 错误；可达性与一致性阻断通过；flag 检查阻断通过（68 个铺垫 flag 仅警告）。
- `npm run release-check -- --strict`：硬错误 0，提醒（strict 转硬错误）0。
- `npm test`：全部测试套件通过（65/65 等断言通过）。
- 真实输入回归：`docs/evidence/t17/playthrough-report.md`（快速 15/15、完整 1/1，16 局全部 0 违反 / 0 Console error）。

## 回退方式

- 源码回退：`git checkout v1.0.0`（或 `git switch --detach v1.0.0`）。
- 产物恢复：将 `dist-backup/dkey-life-v1.0.0-dist.zip` 解压到 `dist/`，再用 `npm run preview` 或任意静态服务器托管。
