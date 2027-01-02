import { createMemo, For, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { parseMarkdown, type Block, type Inline } from './markdown';

interface Props {
  source: string;
  copyLabel: string;
  onCopy: (code: string) => void;
}

function inline(nodes: Inline[]): JSX.Element {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text': return node.text;
      case 'code': return <code class="md-code">{node.text}</code>;
      case 'strong': return <strong>{inline(node.children)}</strong>;
      case 'em': return <em>{inline(node.children)}</em>;
      case 'link': return <a class="md-link" href={node.href} target="_blank" rel="noopener noreferrer">{inline(node.children)}</a>;
    }
  });
}

function block(node: Block, props: Props): JSX.Element {
  switch (node.type) {
    case 'paragraph': return <p>{inline(node.inline)}</p>;
    case 'quote': return <blockquote class="md-quote">{inline(node.inline)}</blockquote>;
    case 'heading': return <Dynamic component={`h${node.level}`} class={`md-h md-h${node.level}`}>{inline(node.inline)}</Dynamic>;
    case 'list': return <Dynamic component={node.ordered ? 'ol' : 'ul'} class="md-list">{node.items.map((item) => <li>{inline(item)}</li>)}</Dynamic>;
    case 'code': return (
      <div class="md-code-block">
        {node.language && <span class="md-code-lang">{node.language}</span>}
        <button type="button" class="md-copy" onClick={() => props.onCopy(node.code)}>{props.copyLabel}</button>
        <pre class="md-pre"><code>{node.code}</code></pre>
      </div>
    );
  }
}

export default function ChatMarkdown(props: Props) {
  const blocks = createMemo(() => parseMarkdown(props.source));
  return <div class="chat-markdown"><For each={blocks()}>{(node) => block(node, props)}</For></div>;
}
