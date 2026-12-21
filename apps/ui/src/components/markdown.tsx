import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const components: Components = {
  // The app never leaves its own page, so a link shows its address instead of opening it.
  a: ({ href, children }) => (
    <span title={href} className="underline">
      {children}
    </span>
  ),
  // Images would need file or network access, which the UI doesn't have.
  img: ({ alt }) => <span>[Image: {alt || 'no description'}]</span>,
};

/** Shows a task document. HTML inside the document is shown as text, never run. */
export function Markdown({ content }: { content: string }) {
  // The block between "---" lines at the top is metadata that the app shows elsewhere.
  const body = content.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {body}
      </ReactMarkdown>
    </div>
  );
}
