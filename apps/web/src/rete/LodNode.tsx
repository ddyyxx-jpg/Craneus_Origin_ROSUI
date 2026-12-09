import { type CSSProperties, type ReactElement } from 'react';
import { Presets as ReactPresets, type ClassicScheme, type RenderEmit } from 'rete-react-plugin';
import { useLod, placeholderSize } from './lod';
import type { RosuiNode } from './nodes';
import { ParamNodeSkeleton } from '../paramNodes/skeleton';
import { ParamGroupNode, ParamValueNode } from '../paramNodes/nodes';
import {
  WorkspaceDriverNode,
  WorkspaceParamNode,
  WorkspaceTopicNode,
} from '../workspaceNodes/nodes';

type NodeData = ClassicScheme['Node'] & {
  width?: number;
  height?: number;
  payload?: unknown;
};
export type ClassicNodeRenderer = (props: {
  data: NodeData;
  emit: RenderEmit<ClassicScheme>;
}) => ReactElement;

type ClassicNodeComponent = ClassicNodeRenderer;

const ClassicNode = ReactPresets.classic.Node as unknown as ClassicNodeComponent;
const RefSocket = ReactPresets.classic.RefSocket as unknown as (props: {
  name: string;
  side: 'input' | 'output';
  socketKey: string;
  nodeId: string;
  emit: RenderEmit<ClassicScheme>;
  payload: unknown;
  'data-testid': string;
  style?: CSSProperties;
}) => ReactElement;

/**
 * 二轮评审 P1-B：无 full 尺寸缓存时按节点类型给默认占位尺寸（单位 px）。
 * 数据来源：2026-11-27 一次性 Playwright 探针（e2e/_probe-sizes.spec.ts，量完即删），
 * 在 full 模式逐类型调用 addNodeKind 后读节点根元素 offsetWidth/Height：
 * Gain/Threshold/Label/Mode/Switch 180×119、Pose 180×144、Inspector 180×71、Script 252×273。
 * 这样 k=0.2 下新建节点切回 k=1 时不会从 180×119 跳到真实高度。
 */
const TYPE_SIZES: Record<string, { width: number; height: number }> = {
  Gain: { width: 180, height: 119 },
  Threshold: { width: 180, height: 119 },
  Label: { width: 180, height: 119 },
  Mode: { width: 180, height: 119 },
  Switch: { width: 180, height: 119 },
  Pose: { width: 180, height: 144 },
  Inspector: { width: 180, height: 71 },
  Script: { width: 252, height: 273 },
  // M6 Phase 2-M1：full 模式实测 DOM offsetWidth/Height（Playwright 探针）。
  // 占位根复用 classic 的 node-shell 尺寸与输入/输出顺序；socket 中心偏移见 e2e/m6-param-nodes.spec.ts。
  ParamValue: { width: 199, height: 199 },
  ParamGroup: { width: 192, height: 139 },
  // M6 Phase 3：full 模式实测 DOM offsetWidth/Height（Playwright 探针）。
  // 三类工作区节点无 full 尺寸缓存时按此占位，切回 k=1 不跳变。
  WorkspaceParam: { width: 448, height: 254 },
  WorkspaceDriver: { width: 180, height: 243 },
  WorkspaceTopic: { width: 250, height: 218 },
};
/** 未知类型的最后兜底：实测经典节点 180×119。 */
const FALLBACK_SIZE = { width: 180, height: 119 };

/** 读取自定义节点类型标签，供占位标题使用。 */
function nodeKind(data: NodeData): string {
  const spec = (data as unknown as RosuiNode).spec;
  return spec?.type ?? 'Node';
}

/**
 * 工作区节点占位骨架：与 full 渲染的 NodeShell 顺序一致（title→output→input）。
 * 端口行用 input-socket-row/output-socket-row 类名避免命中 .node-shell .input/.output 的
 * 应用内边距规则；绝对定位的 row/socket 与 classic preset 的 y=62/98 对齐。
 */
function WorkspaceNodeSkeleton({
  data,
  emit,
  size,
}: {
  data: NodeData;
  emit: RenderEmit<ClassicScheme>;
  size: { width: number; height: number };
}): ReactElement {
  const kind = nodeKind(data);
  const selectedAttr = (data as unknown as { selected?: boolean }).selected;
  const container = document.querySelector<HTMLElement>(
    `[data-node-id='${data.id}'], [data-node-id='${data.id}'] .node-shell`,
  );
  const selected =
    selectedAttr === true ||
    container?.classList.contains('selected') === true ||
    container?.getAttribute('data-selected') === 'true';
  return (
    <div
      className={`node-shell node node-lod node-lod-placeholder${selected ? ' selected' : ''}`}
      data-testid="node-lod"
      data-node-id={data.id}
      data-node-kind={kind}
      data-selected={selected ? 'true' : undefined}
      style={{
        width: `${size.width}px`,
        height: `${size.height}px`,
        boxSizing: 'border-box',
        border: '2px solid transparent',
        margin: '-2px',
        padding: 0,
        position: 'relative',
      }}
    >
      <div className="title" data-testid="title">{data.label}</div>
      <div
        className="output-socket-row"
        data-testid="output-out"
        style={{ position: 'absolute', left: 0, right: 0, top: 28, height: 52, lineHeight: '52px', textAlign: 'center' }}
      >
        <span className="output-title" data-testid="output-title">out</span>
        <RefSocket
          name="output-socket"
          side="output"
          socketKey="out"
          nodeId={data.id}
          emit={emit}
          payload={(data.outputs.out as { socket?: unknown } | undefined)?.socket}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, margin: 0, textAlign: 'center' }}
          data-testid="output-socket"
        />
      </div>
      <div
        className="input-socket-row"
        data-testid={`input-${kind.toLowerCase()}`}
        style={{ position: 'absolute', left: 0, right: 0, top: 64, height: 52, lineHeight: '52px', textAlign: 'center' }}
      >
        <RefSocket
          name="input-socket"
          side="input"
          socketKey={Object.keys(data.inputs)[0] ?? ''}
          nodeId={data.id}
          emit={emit}
          payload={Object.values(data.inputs)[0]?.socket}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, margin: 0, textAlign: 'center' }}
          data-testid="input-socket"
        />
        <span className="input-title" data-testid="input-title">{kind}</span>
      </div>
    </div>
  );
}

/**
 * 缩放低于占位阈值时的节点：保留标题与输入/输出 socket DOM，隐藏真实控件。
 *
 * 不卸载 Rete 的 NodeView，只切 React 子树，因此 socket 在
 * SocketsPositionsStorage 中仍唯一。占位根节点复用 classic 的
 * node-shell/node/selected DOM 布局类，socket 几何与 full 模式逐像素一致。
 */
function PlaceholderNode({
  data,
  emit,
}: {
  data: NodeData;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const size = placeholderSize(data.id) ?? TYPE_SIZES[nodeKind(data)] ?? FALLBACK_SIZE;
  // M6 Phase 2-M1 / Phase 3：有 full 骨架的节点 full/placeholder 复用同一结构，
  // socket 的顺序和中心逐像素一致；其余经典节点仍走下方 output→input 布局。
  if (data instanceof ParamValueNode || data instanceof ParamGroupNode) {
    return <ParamNodeSkeleton data={data} emit={emit} placeholder />;
  }
  if (
    data instanceof WorkspaceParamNode ||
    data instanceof WorkspaceDriverNode ||
    data instanceof WorkspaceTopicNode
  ) {
    return <WorkspaceNodeSkeleton data={data} emit={emit} size={size} />;
  }
  // P2-C：选中态由 createEditor 的 nodepicked 管道写到 area.nodeViews 容器 DOM；
  // 本应用不使用 Rete node.selected，因此只从容器 class/data-selected 读回。
  const container = document.querySelector<HTMLElement>(
    `[data-node-id='${data.id}'], [data-node-id='${data.id}'] .node-shell`,
  );
  const selected =
    container?.classList.contains('selected') === true ||
    container?.getAttribute('data-selected') === 'true';
  const inputs = Object.entries(data.inputs);
  const outputs = Object.entries(data.outputs);
  return (
    <div
      className={`node-shell node node-lod node-lod-placeholder${selected ? ' selected' : ''}`}
      data-testid="node-lod"
      data-node-id={data.id}
      data-node-kind={nodeKind(data)}
      data-selected={selected ? 'true' : undefined}
      style={{ width: `${size.width}px`, height: `${size.height}px` }}
    >
      <div className="title" data-testid="title">{data.label}</div>
      {outputs.map(([key, output]) =>
        output ? (
          <div className="output" key={`out:${key}`} data-testid={`output-${key}`}>
            <span className="output-title" data-testid="output-title">{output.label}</span>
            <RefSocket
              name="output-socket"
              side="output"
              socketKey={key}
              nodeId={data.id}
              emit={emit}
              payload={output.socket}
              data-testid="output-socket"
            />
          </div>
        ) : null,
      )}
      {inputs.map(([key, input]) =>
        input ? (
          <div className="input" key={`in:${key}`} data-testid={`input-${key}`}>
            <RefSocket
              name="input-socket"
              side="input"
              socketKey={key}
              nodeId={data.id}
              emit={emit}
              payload={input.socket}
              data-testid="input-socket"
            />
            <span className="input-title" data-testid="input-title">{input.label}</span>
          </div>
        ) : null,
      )}
    </div>
  );
}

/**
 * 自定义节点（Inspector/Script）的 LOD 包装：full 透传原组件，
 * placeholder 走与尺寸一致的端口占位组件。
 */
export function withCustomNodeLod(
  renderFull: (props: { data: NodeData; emit: RenderEmit<ClassicScheme> }) => ReactElement,
): (props: { data: NodeData; emit: RenderEmit<ClassicScheme> }) => ReactElement {
  return function LodWrappedCustomNode(props): ReactElement {
    const lod = useLod();
    return lod === 'placeholder' ? <PlaceholderNode {...props} /> : renderFull(props);
  };
}

/** 所有节点共用的 LOD 包装：full 走原渲染器，placeholder 走端口占位。 */
export function withNodeLod(
  renderFull: (props: { data: NodeData; emit: RenderEmit<ClassicScheme> }) => ReactElement,
): (props: { data: NodeData; emit: RenderEmit<ClassicScheme> }) => ReactElement {
  return function LodWrappedNode(props): ReactElement {
    const lod = useLod();
    if (lod === 'placeholder') return <PlaceholderNode {...props} />;
    return renderFull(props);
  };
}

export function classicNodeRenderer(props: {
  data: NodeData;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  return <ClassicNode {...props} />;
}
