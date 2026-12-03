import { type ReactElement, type ReactNode } from 'react';
import { Presets as ReactPresets, type ClassicScheme, type RenderEmit } from 'rete-react-plugin';

import { type ParamGroupNode, type ParamValueNode } from './nodes';

/**
 * full 与 placeholder 共用同一 socket DOM 骨架，中心坐标逐像素一致。
 * .node-shell 自带 4px padding + 2px border，因此这里给内容盒子的尺寸是
 * TYPE_SIZES 减 12px，保证外层 bounding box 等于 TYPE_SIZES。
 */
export const PARAM_SHELL_SIZES = {
  ParamValue: { width: 199, height: 199 },
  ParamGroup: { width: 192, height: 139 },
} as const;

export type ParamNodeKind = keyof typeof PARAM_SHELL_SIZES;

const SHELL_INSET = 12;
const SOCKET_BOX = 36;
const SOCKET_MARGIN = (SOCKET_BOX - 24) / 2;

const socketStyle = {
  width: `${SOCKET_BOX}px`,
  height: `${SOCKET_BOX}px`,
  minWidth: `${SOCKET_BOX}px`,
  minHeight: `${SOCKET_BOX}px`,
  boxSizing: 'border-box',
  flex: '0 0 auto',
} as const;

const titleStyle = {
  height: '4px',
  lineHeight: '4px',
  padding: '2px 4px 4px',
  margin: 0,
} as const;

const inputStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  textAlign: 'left',
  height: `${SOCKET_BOX}px`,
  boxSizing: 'border-box',
  marginLeft: `-${SOCKET_MARGIN}px`,
} as const;

const outputStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  textAlign: 'right',
  height: `${SOCKET_BOX}px`,
  boxSizing: 'border-box',
  marginRight: `-${SOCKET_MARGIN}px`,
} as const;

/** 共享 socket 中心在节点局部坐标中的固定位置（实测值，偏差 ≤2px）。 */
export const PARAM_SOCKET_CENTERS = {
  input: { dx: 6, dy: 22 },
  outputDx: (kind: ParamNodeKind): number => PARAM_SHELL_SIZES[kind].width - 6,
  outputDy: 58,
} as const;

/**
 * ParamValue/ParamGroup 的 full 与 placeholder 共用输入/输出 DOM 骨架：
 * placeholder 只省略面板内容，socket 中心与外框完全一致。
 */
export function ParamNodeSkeleton({
  data,
  emit,
  placeholder = false,
  children,
}: {
  data: ParamValueNode | ParamGroupNode;
  emit: RenderEmit<ClassicScheme>;
  placeholder?: boolean;
  children?: ReactNode;
}): ReactElement {
  const kind: ParamNodeKind = data.spec.type === 'ParamGroup' ? 'ParamGroup' : 'ParamValue';
  const outer = PARAM_SHELL_SIZES[kind];
  const inner = {
    width: outer.width - SHELL_INSET,
    height: outer.height - SHELL_INSET,
  };
  const inputKey = kind === 'ParamGroup' ? 'group' : 'source';
  const inputSocket = data.inputs[inputKey]!;
  const selected =
    data.selected === true ||
    (typeof document !== 'undefined' &&
      document
        .querySelector<HTMLElement>(`[data-node-id='${data.id}']`)
        ?.classList.contains('selected') === true);
  return (
    <div
      className={`node-shell${selected ? ' selected' : ''}`}
      data-testid={placeholder ? 'node-lod' : 'param-skeleton'}
      data-node-id={data.id}
      data-node-kind={kind}
      data-selected={selected ? 'true' : undefined}
      style={{
        width: `${inner.width}px`,
        height: `${inner.height}px`,
        boxSizing: 'content-box',
      }}
    >
      <div className="title" data-testid="title" style={titleStyle}>{data.label}</div>
      <div className="input" data-testid={`input-${inputKey}`} style={inputStyle}>
        <span style={socketStyle}>
          <ReactPresets.classic.RefSocket
            name="input-socket"
            side="input"
            socketKey={inputKey}
            nodeId={data.id}
            emit={emit}
            payload={inputSocket.socket}
            data-testid="input-socket"
          />
        </span>
        <span className="input-title" data-testid="input-title">{inputKey}</span>
      </div>
      <div className="output" data-testid="output-out" style={outputStyle}>
        <span className="output-title" data-testid="output-title">out</span>
        <span style={socketStyle}>
          <ReactPresets.classic.RefSocket
            name="output-socket"
            side="output"
            socketKey="out"
            nodeId={data.id}
            emit={emit}
            payload={data.outputs.out!.socket}
            data-testid="output-socket"
          />
        </span>
      </div>
      {children}
    </div>
  );
}

/** 选中态由 Rete 外层容器维护，这里简单透传，避免重复读取 DOM。 */
export function paramSkeletonSelected(data: ParamValueNode | ParamGroupNode): boolean {
  return data.selected === true;
}

