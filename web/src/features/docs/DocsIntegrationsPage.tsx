import { ArrowRight, ExternalLink } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { t } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlock';

interface Props { locale: Locale; }

export default function DocsIntegrationsPageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="docs-page docs-article-page docs-integrations-page">
      <header class="docs-article-heading">
        <div class="docs-kicker"><span class="docs-kicker-line"></span>{copy().integrations.eyebrow}</div>
        <h1>{copy().integrations.title}</h1>
        <p>{copy().integrations.intro}</p>
      </header>

      <section class="docs-section">
        <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>01</span><h2>{copy().integrations.connectionTitle}</h2><p>{copy().integrations.connectionBody}</p></div>
        <div class="docs-table-wrap"><table class="docs-table"><tbody>{copy().integrations.connectionFields.map((field) => <tr><td>{field.label}</td><td><code>{field.value}</code></td></tr>)}</tbody></table></div>
        <div class="docs-callout"><strong>{copy().integrations.compatibilityNote}</strong></div>
      </section>

      <section class="docs-section">
        <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>02</span><h2>{copy().integrations.title}</h2><p>{t(props.locale, 'Jump to')}</p></div>
        <div class="docs-guide-grid">
          {copy().integrations.guides.map((guide) => (
            <article class="docs-guide-card" id={guide.id}>
              <div class="docs-guide-card-head"><span class="docs-flow-number">{String(guide.title.length).padStart(2, '0')}</span><div><h3>{guide.title}</h3><p>{guide.summary}</p></div></div>
              {guide.fields.length > 0 && <div class="docs-table-wrap"><table class="docs-table"><tbody>{guide.fields.map((field) => <tr><td>{field.label}</td><td><code>{field.value}</code></td></tr>)}</tbody></table></div>}
              <ol>{guide.steps.map((step) => <li>{step}</li>)}</ol>
              {guide.code && <DocsCodeBlockSolid sample={guide.code} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />}
              {guide.note && <div class="docs-inline-note"><ExternalLink size={15} /><span>{guide.note}</span></div>}
            </article>
          ))}
        </div>
      </section>

      <section class="docs-section">
        <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>03</span><h2>{copy().integrations.troubleshootingTitle}</h2></div>
        <div class="docs-troubleshooting">{copy().integrations.troubleshooting.map((item) => <div class="docs-trouble-card"><strong>{item.title}</strong><p>{item.body}</p></div>)}</div>
      </section>

      <section class="docs-next-card"><div><span class="docs-kicker"><ArrowRight size={14} /></span><h2>{t(props.locale, 'Next')}</h2><p>{copy().integrations.title}</p></div><a class="docs-primary-button" href={pagePaths['docs-reference']}>{t(props.locale, 'API reference')} <ArrowRight size={16} /></a></section>
    </div>
  );
}
