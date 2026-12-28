import { AlertTriangle, Database, KeyRound, ShieldCheck } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlockSolid';

interface Props { locale: Locale; }

export default function DocsReferencePageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="docs-page docs-article-page docs-reference-page">
      <header class="docs-article-heading">
        <div class="docs-kicker"><span class="docs-kicker-line"></span>{copy().reference.eyebrow}</div>
        <h1>{copy().reference.title}</h1>
        <p>{copy().reference.intro}</p>
      </header>

      <section class="docs-reference-section">
        <div class="docs-section-heading" id="endpoints"><span class="docs-section-number">01</span><h2>{copy().reference.endpointTitle}<a class="docs-anchor" href="#endpoints" aria-label={`#${copy().reference.endpointTitle}`}>#</a></h2></div>
        <div class="docs-table-wrap"><table class="docs-table">
          <thead><tr>{copy().reference.endpointHeaders.map((header) => <th>{header}</th>)}</tr></thead>
          <tbody>{copy().reference.endpoints.map((endpoint) => <tr><td><span classList={{ 'docs-method-post': endpoint.method === 'POST', 'docs-method-get': endpoint.method === 'GET', 'docs-method-delete': endpoint.method === 'DELETE' }}>{endpoint.method}</span></td><td><code>{endpoint.path}</code></td><td>{endpoint.protocol}</td><td>{endpoint.description}</td></tr>)}</tbody>
        </table></div>
      </section>

      <section class="docs-reference-two-column">
        <article class="docs-reference-card" id="authentication"><div class="docs-reference-icon"><KeyRound size={18} aria-hidden="true" /></div><span class="docs-section-number">02</span><h2>{copy().reference.authTitle}<a class="docs-anchor" href="#authentication" aria-label={`#${copy().reference.authTitle}`}>#</a></h2><p>{copy().reference.authBody}</p><DocsCodeBlockSolid sample={copy().reference.authCode} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} /></article>
        <article class="docs-reference-card" id="model-resolution"><div class="docs-reference-icon"><Database size={18} aria-hidden="true" /></div><span class="docs-section-number">03</span><h2>{copy().reference.modelTitle}<a class="docs-anchor" href="#model-resolution" aria-label={`#${copy().reference.modelTitle}`}>#</a></h2><p>{copy().reference.modelBody}</p><DocsCodeBlockSolid sample={copy().reference.modelCode} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} /></article>
      </section>

      <section class="docs-reference-section">
        <div class="docs-section-heading" id="runtime-configuration"><span class="docs-section-number">04</span><h2>{copy().reference.environmentTitle}<a class="docs-anchor" href="#runtime-configuration" aria-label={`#${copy().reference.environmentTitle}`}>#</a></h2><p>{copy().reference.environmentBody}</p></div>
        <div class="docs-table-wrap"><table class="docs-table"><thead><tr>{copy().reference.environmentHeaders.map((header) => <th>{header}</th>)}</tr></thead><tbody>{copy().reference.environmentRows.map((row) => <tr><td><code>{row.name}</code></td><td><code>{row.value}</code></td><td>{row.description}</td></tr>)}</tbody></table></div>
      </section>

      <section class="docs-safety-section">
        <div class="docs-safety-heading" id="operational-boundaries"><div class="docs-security-icon"><ShieldCheck size={18} aria-hidden="true" /></div><div><span class="docs-section-number">05</span><h2>{copy().reference.safetyTitle}<a class="docs-anchor" href="#operational-boundaries" aria-label={`#${copy().reference.safetyTitle}`}>#</a></h2></div></div>
        <ul class="docs-safety-list" aria-live="polite">{copy().reference.safetyItems.map((item) => <li><span class="docs-warning-icon"><AlertTriangle size={15} aria-hidden="true" /></span><span>{item}</span></li>)}</ul>
      </section>
    </div>
  );
}
