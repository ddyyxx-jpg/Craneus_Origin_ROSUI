import { getSharedClient } from '../ros';
import type { ParamEventLike } from '../ros/types';
import {
  ParamSourceRef,
  resolveSourceValue,
  type OpenParamWrite,
  type OpenVscode,
} from './model';

/**
 * App 集成在这里注入 VSCode 打开发生器；WS-D 不写 agent HTTP/token。
 * 未注入时使用安全的 no-op，避免测试/纯图加载触发网络。
 */
let openVscode: OpenVscode = () => undefined;

const valueCache = new Map<string, unknown>();

/** 暴露给 App 的注入点；返回注销当前回调的函数。 */
export function setParamNodeOpenVscode(callback: OpenVscode): () => void {
  openVscode = callback;
  return () => {
    if (openVscode === callback) openVscode = () => undefined;
  };
}

export function getParamNodeOpenVscode(): OpenVscode {
  return (request) => openVscode(request);
}

/**
 * 写回弹窗注入点：默认 no-op，App 可按当前 workspace 的 M2Client/设置打开 ParamWriteDialog。
 * 不注入时节点只展示 VSCode 入口，不会产生任何写回请求。
 */
let openParamWrite: OpenParamWrite = () => undefined;

export function setParamNodeOpenWrite(callback: OpenParamWrite): () => void {
  openParamWrite = callback;
  return () => {
    if (openParamWrite === callback) openParamWrite = () => undefined;
  };
}

export function getParamNodeOpenWrite(): OpenParamWrite {
  return (request) => openParamWrite(request);
}

/** App 集成可注入当前值快照；未注入时通过 RosClient 缓存按 keyPath 查找。 */
export function setParamNodeValueResolver(resolver: (source: ParamSourceRef) => unknown): () => void {
  valueResolver = resolver;
  return () => {
    if (valueResolver === resolver) valueResolver = defaultResolver;
  };
}

let valueResolver: (source: ParamSourceRef) => unknown = defaultResolver;

function defaultResolver(source: ParamSourceRef): unknown {
  return valueCache.has(source.keyPath) ? valueCache.get(source.keyPath) : source.value;
}

export function getParamNodeValue(source: ParamSourceRef): unknown {
  return resolveSourceValue(source, valueResolver(source));
}

/** App 集成可订阅 rosbridge 参数事件，把当前值回填到所有参数节点。 */
export function attachParamEventSubscription(client: {
  subscribeAllParamEvents(cb: (evt: ParamEventLike) => void): () => void;
}): () => void {
  return client.subscribeAllParamEvents((event) => {
    for (const param of [...event.newParameters, ...event.changedParameters]) {
      valueCache.set(param.name, param.value);
    }
    for (const param of event.deletedParameters) {
      valueCache.delete(param.name);
    }
  });
}

/** 默认订阅共享 RosClient；返回函数供 App 卸载时清理。 */
export function subscribeParamNodeValues(): () => void {
  return attachParamEventSubscription(getSharedClient());
}
