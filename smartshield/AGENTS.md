# SmartShield 工程约定

`PRD & TDD.md` 是 Demo 的定稿设计，本目录存放源码、规格与运行说明，变更按 `openspec/changes/` 中的 proposal、specs、design、tasks 推进。

- `../data/dcic2023/` 是可选的离线训练原始输入（本地保存，不入库）。
- `backend/app/services/` 放可共享的 Python 领域逻辑，`backend/scripts/` 放命令行入口，`backend/tests/` 放自动化测试。模块、函数和类使用英文名称、类型标注和文档字符串。
- `backend/data/` 只放可重新生成的本地结果，每次完整运行输出到新目录。根目录 `tmp/` 用于临时取证。清理文件和安装依赖须经确认。
- `frontend/src/` 放工作台组件、API 类型和客户端；`frontend/tests/` 放流解析和浏览器验收。前端锁定 npm 依赖，产物在 `frontend/dist/`。本地处置记录保存在不入库的 `backend/state/`。
- 从仓库根目录执行 `npm test --prefix smartshield/frontend` 和 `npm run build --prefix smartshield/frontend`。
- 从仓库根目录运行 `uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests -v`，并在本目录运行 `openspec validate --strict --all`。
