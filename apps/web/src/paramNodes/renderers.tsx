import { useRef, useState, type ReactElement } from 'react';
import { Drag } from 'rete-react-plugin';
import { type ClassicScheme, type RenderEmit } from 'rete-react-plugin';
import { withNodeLod, type ClassicNodeRenderer } from '../rete/LodNode';
import { ParamNodeSkeleton } from './skeleton';
import {
  filterParamSources,
  flattenGroups,
  groupParamSources,
  PARAM_LIST_COLLAPSE_THRESHOLD,
  type ParamGroupEntry,
  type ParamSourceRef,
} from './model';
import { ParamConsumer, ParamGroupNode, ParamValueNode, paramConsumerOf } from './nodes';

const panelStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '6px',
  fontSize: '11px',
  lineHeight: 1.4,
  background: 'rgba(12, 16, 24, 0.92)',
  color: '#dce6f5',
  borderTop: '1px solid rgba(255,255,255,0.12)',
} as const;

const rowStyle = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: '4px',
  padding: '3px 2px',
  borderBottom: '1px solid rgba(255,255,255,0.08)',
} as const;

function formatValue(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return `[${value.join(', ')}]`;
  return JSON.stringify(value);
}

function SourceMeta({ source }: { source: ParamSourceRef }): ReactElement {
  return (
    <>
      <span data-testid="param-source-file" className="param-source-file">{source.relativePath ?? source.filePath}</span>
      <span data-testid="param-source-line" className="param-source-line">:{source.line}:{source.column}</span>
      <span data-testid="param-source-type" className="param-source-type">{source.valueType}</span>
      <span data-testid="param-source-path" className="param-source-path">{source.keyPath}</span>
    </>
  );
}

/** 参数来源列表：>6 条默认折叠，提供按 keyPath/文件/类型搜索。 */
export function ParamSourceList({
  consumer,
  namespace = 'consumer',
}: {
  consumer: ParamConsumer;
  namespace?: string;
}): ReactElement {
  const collapsible = consumer.sources.length > PARAM_LIST_COLLAPSE_THRESHOLD;
  const [expanded, setExpanded] = useState(!collapsible);
  const [query, setQuery] = useState('');
  const visible = filterParamSources(consumer.sources, query);
  return (
    <div
      className="param-consumer-panel"
      data-testid="param-consumer-panel"
      data-count={consumer.sources.length}
      style={panelStyle}
      onWheel={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="param-consumer-header" data-testid="param-consumer-header">
        <span>参数 {consumer.sources.length}</span>
        {collapsible ? (
          <button
            type="button"
            data-testid="param-consumer-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? '折叠' : '展开'}
          </button>
        ) : null}
      </div>
      {expanded ? (
        <>
          {collapsible ? (
            <input
              data-testid="param-consumer-search"
              aria-label="搜索参数"
              placeholder="搜索 keyPath / 文件 / 类型"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', margin: '4px 0' }}
            />
          ) : null}
          <div data-testid="param-consumer-list">
            {visible.map((source) => (
              <div className="param-consumer-row" data-testid="param-consumer-row" key={source.keyPath} style={rowStyle}>
                <div>
                  <div data-testid="param-consumer-path">{source.keyPath}</div>
                  <div>
                    <SourceMeta source={source} />
                  </div>
                  <div data-testid="param-consumer-value">{formatValue(consumer.valueFor(source))}</div>
                </div>
                <div className="param-consumer-actions">
                  <button
                    type="button"
                    data-testid="param-write-entry"
                    aria-label={`写回 ${source.keyPath}`}
                    onClick={() => consumer.openWrite(source)}
                  >
                    写回
                  </button>
                  <button
                    type="button"
                    data-testid="param-consumer-open"
                    aria-label={`在 VSCode 打开 ${source.keyPath}`}
                    onClick={() => consumer.openInVscode(source)}
                  >
                    在 VSCode 打开
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <span data-testid="param-consumer-namespace" hidden>{namespace}</span>
    </div>
  );
}

/** ParamValue 节点：来源位置 + 类型 + 当前值 + keyPath，双击或按钮调用注入回调。 */
export function ParamValueNodeComponent({
  data,
  emit,
}: {
  data: ParamValueNode;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const [version, setVersion] = useState(0);
  void version;
  const shellRef = useRef<HTMLDivElement>(null);
  Drag.useNoDrag(shellRef);
  const open = (): void => {
    data.openInVscode();
    setVersion((value) => value + 1);
  };
  return (
    <ParamNodeSkeleton data={data} emit={emit}>
      <div ref={shellRef} onDoubleClick={open}>
        <div
          className="param-source-panel"
          data-testid="param-value-panel"
          data-node-id={data.id}
          style={panelStyle}
        >
          <div data-testid="param-source-meta">
            <SourceMeta source={data.source} />
          </div>
          <div data-testid="param-source-value">{formatValue(data.currentValue())}</div>
          <div className="param-source-actions">
            <button type="button" data-testid="param-write-entry" onClick={() => data.openWrite()}>写回</button>
            <button type="button" data-testid="param-open-vscode" onClick={open}>在 VSCode 打开</button>
          </div>
        </div>
      </div>
    </ParamNodeSkeleton>
  );
}

/** ParamGroup 节点：可折叠清单 + 每条来源的位置/类型/当前值，点击条目打开 VSCode。 */
export function ParamGroupNodeComponent({
  data,
  emit,
}: {
  data: ParamGroupNode;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  const open = (source: ParamSourceRef): void => data.openInVscode(source);
  const groups = groupParamSources(data.sources);
  return (
    <ParamNodeSkeleton data={data} emit={emit}>
      <div
        className="param-group-panel"
        data-testid="param-group-panel"
        data-count={data.sources.length}
        style={panelStyle}
        onWheel={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {groups.map((entry, index) => (
          <div className="param-group" key={`${entry.group ?? '(root)'}:${index}`}>
            <div data-testid="param-group-name">{entry.group ?? '(root)'}</div>
            {entry.sources.map((source) => (
              <div
                className="param-group-row"
                data-testid="param-group-row"
                key={source.keyPath}
                style={rowStyle}
                onDoubleClick={() => open(source)}
              >
                <div>
                  <div data-testid="param-source-path">{source.keyPath}</div>
                  <div><SourceMeta source={source} /></div>
                  <div data-testid="param-group-value">{formatValue(data.valueFor(source))}</div>
                </div>
                <div className="param-group-actions">
                  <button
                    type="button"
                    data-testid="param-write-entry"
                    onClick={() => data.openWrite(source)}
                  >
                    写回
                  </button>
                  <button
                    type="button"
                    data-testid="param-group-open"
                    onClick={() => open(source)}
                  >
                    在 VSCode 打开
                  </button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </ParamNodeSkeleton>
  );
}

/** 给任意已注册节点附着的消费清单：旧 Node 渲染器尾部插入（不改 App.tsx）。 */
export function ConsumerNodePanel({ data }: { data: unknown }): ReactElement | null {
  const node = data as Parameters<typeof paramConsumerOf>[0];
  const consumer = paramConsumerOf(node);
  if (!consumer) return null;
  return <ParamSourceList consumer={consumer} namespace={(node as unknown as { spec?: { type?: string } }).spec?.type ?? 'consumer'} />;
}

/** customNode 分派：参数节点使用自定义渲染，同时保留 LOD；其余走原分派。 */
export function customNodeWithParams(
  data: { payload: unknown },
  classicRender: ClassicNodeRenderer,
): ((props: { data: unknown; emit: RenderEmit<ClassicScheme> }) => ReactElement) | null {
  const payload = data.payload;
  if (paramConsumerOf(payload as never)) {
    return withNodeLod((props) => (
      <>
        {classicRenderCall({ render: classicRender, data: props.data, emit: props.emit })}
        <ConsumerNodePanel data={props.data} />
      </>
    )) as (props: { data: unknown; emit: RenderEmit<ClassicScheme> }) => ReactElement;
  }
  return null;
}

function classicRenderCall({
  render,
  data,
  emit,
}: {
  render: ClassicNodeRenderer;
  data: unknown;
  emit: RenderEmit<ClassicScheme>;
}): ReactElement {
  return render({ data: data as Parameters<ClassicNodeRenderer>[0]['data'], emit });
}

export function customNodeWithParamsOnly(
  data: { payload: unknown },
): ((props: { data: unknown; emit: RenderEmit<ClassicScheme> }) => ReactElement) | null {
  const payload = data.payload;
  if (payload instanceof ParamValueNode || payload instanceof ParamGroupNode) {
    return withNodeLod((props) => (
      <>
        {payload instanceof ParamValueNode ? (
          <ParamValueNodeComponent data={props.data as unknown as ParamValueNode} emit={props.emit} />
        ) : (
          <ParamGroupNodeComponent data={props.data as unknown as ParamGroupNode} emit={props.emit} />
        )}
        <ConsumerNodePanel data={props.data} />
      </>
    )) as (props: { data: unknown; emit: RenderEmit<ClassicScheme> }) => ReactElement;
  }
  return null;
}

/** 所有参数来源的扁平视图（供测试断言顺序：分组后按首次出现顺序）。 */
export function visibleSources(groups: readonly ParamGroupEntry[]): readonly ParamSourceRef[] {
  return flattenGroups(groups);
}
