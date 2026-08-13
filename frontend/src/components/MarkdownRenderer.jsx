import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeRaw from 'rehype-raw'
import 'katex/dist/katex.min.css'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'
import Prism from 'prismjs'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-javascript'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-sql'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-markdown'

export default function MarkdownRenderer({ content, className = '' }) {
  if (!content) return null

  return (
    <div className={`max-w-none ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeRaw]}
        components={{
          table: ({ node, ...props }) => (
            <div className="overflow-x-auto my-3">
              <table className="w-full border-collapse text-sm" {...props} />
            </div>
          ),
          th: ({ node, ...props }) => (
            <th className="border border-dark-border px-3 py-2 bg-dark-surface text-left font-medium text-gray-300" {...props} />
          ),
          td: ({ node, ...props }) => (
            <td className="border border-dark-border px-3 py-2 text-gray-200" {...props} />
          ),
          code: ({ node, inline, className, children, ...props }) => {
            const match = /language-(\w+)/.exec(className || '')
            if (!inline && match) {
              return (
                <SyntaxHighlighter
                  language={match[1]}
                  style={oneDark}
                  customStyle={{ margin: '8px 0', fontSize: '13px', borderRadius: '8px' }}
                  showLineNumbers={false}
                  {...props}
                >
                  {String(children).replace(/\n$/, '')}
                </SyntaxHighlighter>
              )
            }
            if (inline) {
              return (
                <code className="px-1.5 py-0.5 bg-dark-surface rounded text-primary-300 text-sm font-mono" {...props}>
                  {children}
                </code>
              )
            }
            return (
              <pre className="my-2 p-3 bg-dark-bg rounded-lg overflow-x-auto">
                <code className="text-sm font-mono text-gray-200" {...props}>
                  {children}
                </code>
              </pre>
            )
          },
          pre: ({ node, children, ...props }) => {
            // Если pre содержит code с языком — пропускаем (обработается в code)
            if (children?.props?.className?.includes('language-')) {
              return <>{children}</>
            }
            return (
              <pre className="my-2 p-3 bg-dark-bg rounded-lg overflow-x-auto text-sm font-mono text-gray-200" {...props}>
                {children}
              </pre>
            )
          },
          img: ({ node, ...props }) => (
            <img className="max-w-full rounded-lg my-2" loading="lazy" {...props} />
          ),
          a: ({ node, ...props }) => (
            <a className="text-primary-400 hover:text-primary-300 underline" target="_blank" rel="noopener noreferrer" {...props} />
          ),
          p: ({ node, ...props }) => <p className="text-gray-200 text-sm my-2 leading-relaxed" {...props} />,
          h1: ({ node, ...props }) => <h1 className="text-xl font-bold text-white mt-4 mb-2" {...props} />,
          h2: ({ node, ...props }) => <h2 className="text-lg font-bold text-white mt-3 mb-2" {...props} />,
          h3: ({ node, ...props }) => <h3 className="text-base font-semibold text-white mt-2 mb-1" {...props} />,
          ul: ({ node, ...props }) => <ul className="list-disc list-inside text-gray-200 space-y-1 text-sm" {...props} />,
          ol: ({ node, ...props }) => <ol className="list-decimal list-inside text-gray-200 space-y-1 text-sm" {...props} />,
          li: ({ node, ...props }) => <li className="text-sm" {...props} />,
          blockquote: ({ node, ...props }) => (
            <blockquote className="border-l-4 border-primary-500 pl-4 text-gray-400 italic my-2" {...props} />
          ),
          strong: ({ node, ...props }) => <strong className="text-white font-semibold" {...props} />,
          em: ({ node, ...props }) => <em className="text-gray-300" {...props} />,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
