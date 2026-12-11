# SmartShield 发布前检查清单

用于在打包发布或演示前核对门禁、脱敏状态与运行环境。

## 一、自动化门禁（一键执行）

从仓库根目录运行：

```powershell
.\smartshield\scripts\preflight_release.ps1
```

该脚本自动检查：
- Git 索引防泄漏（确认 `.env`、`backend/state/`、`backend/data/`、`frontend/dist/`、`node_modules/`、`tmp/` 均未入库）
- `smartshield/backend/data/model-v1/` 6 个必需模型产物齐全
- 后端 `unittest` 全量通过
- 前端 `node --test` 与 `tsc --noEmit && vite build` 通过
- `openspec validate --all --strict` 通过
- 若本地 `8017` 服务已运行，自动执行接口延迟基准检查

## 二、演示前核对

- [ ] 启动本地服务并重置演示状态：`.\smartshield\scripts\start_demo.ps1 -ResetActions -Open`
- [ ] 核对 `#showcase` 4 幕切换、多账户图谱悬停/点击联动 AI 对话框及沙盒实时重算
- [ ] 如需在线 DeepSeek 研判，确认本机 `smartshield/backend/.env` 已配置且未被 Git 追踪

## 三、干净源码归档命令参考

```powershell
git archive --format=zip --prefix=smartshield/ -o tmp/smartshield-src.zip HEAD smartshield README.md AGENTS.md
```
