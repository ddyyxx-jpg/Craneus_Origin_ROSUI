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

第三条是根级 discover，`tests/_bootstrap.py` / `tests/conftest.py` 会合成 `rosui_agent` 包上下文，避免 `No module named '_bootstrap'` 或相对导入失败。测试只使用临时目录，不启动真实服务。
