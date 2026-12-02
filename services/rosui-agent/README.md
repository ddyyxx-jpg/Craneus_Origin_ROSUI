# ROSUI local agent

从仓库根运行（loopback-only，默认端口 `8787`。使用代理主机上实际存在的工作区绝对路径；不要把下面的示例路径照抄到别的机器）：

```bash
ROSUI_AGENT_TOKEN='your-local-token' python3 services/rosui-agent/server.py \
  --allowed-root /abs/workspace
# 或：python3 services/rosui-agent/server.py --token 'your-local-token' --allowed-root /abs/workspace
```

`--help` 只打印用法并以 0 退出，不会绑定端口，也不需要 token：

```bash
python3 services/rosui-agent/server.py --help
```

不要在没有 token 的情况下启动服务；agent 会 fail-closed 并以退出码 2 结束。

## Python 测试

从仓库根执行下列任一命令：

```bash
python3 -m unittest discover -s services/rosui-agent/tests/agent -p 'test_*.py' -v
python3 -m unittest discover -s services/rosui-agent/tests/project -p 'test_*.py' -v
python3 -m unittest discover -s services/rosui-agent/tests -p 'test_*.py' -v
```

第三条是根级 discover，`tests/_bootstrap.py` / `tests/conftest.py` 会合成 `rosui_agent` 包上下文，避免 `No module named '_bootstrap'` 或相对导入失败。测试只使用临时目录与 loopback 端口 `0` 的 ephemeral server，不启动默认 `8787` 常驻服务，也不写入 `ROSWORK` 或默认的 `~/.config/rosui` 路径。

`/api/*` 只接受 GET/POST；`OPTIONS /api/*` 返回统一的 `BAD_REQUEST` JSON envelope，`Connection: close`，不提供 CORS 允许头。`X-Rosui-Token` 必须恰好出现一次；重复头一律 `UNAUTHORIZED`。YAML 文件因大小/alias/node 上限转为文本索引时，`parseStatus` 标为 `partial` 并保留 `yaml.parse` warning。
