import { ArrowRight, Check, ShieldCheck } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { t } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlock';

interface Props { locale: Locale; }

export default function DocsQuickstartPageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="docs-page docs-article-page">
      <header class="docs-article-heading">
        <div class="docs-kicker"><span class="docs-kicker-line"></span>{copy().quickstart.eyebrow}</div>
        <h1>{copy().quickstart.title}</h1>
        <p>{copy().quickstart.intro}</p>
      </header>

      <div class="docs-step-grid">
        {copy().quickstart.steps.map((step) => (
          <article class="docs-step-card">
            <div class="docs-step-number">{step.number}</div>
            <div class="docs-step-content"><h2>{step.title}</h2><p>{step.body}</p>{step.code && <DocsCodeBlockSolid sample={step.code} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />}{step.note && <div class="docs-inline-note"><ShieldCheck size={15} /><span>{step.note}</span></div>}</div>
          </article>
        ))}
      </div>

      <section class="docs-article-section">
        <div class="docs-section-heading"><span class="docs-kicker">02</span><h2>{copy().quickstart.requestTitle}</h2><p>{copy().quickstart.requestBody}</p></div>
        <DocsCodeBlockSolid sample={copy().quickstart.request} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />
        <DocsCodeBlockSolid sample={copy().quickstart.powershell} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />
      </section>

      <section class="docs-article-section docs-checklist-section">
        <div class="docs-section-heading"><span class="docs-kicker">03</span><h2>{copy().quickstart.checklistTitle}</h2></div>
        <ul class="docs-checklist">
          {copy().quickstart.checklist.map((item) => <li><span><Check size={14} /></span>{item}</li>)}
        </ul>
      </section>

      <section class="docs-next-card">
        <div><span class="docs-kicker">{t(props.locale, 'Next')}</span><h2>{copy().quickstart.nextTitle}</h2><p>{copy().quickstart.nextBody}</p></div>
        <a class="docs-primary-button" href={pagePaths['docs-integrations']}>{copy().shell.documentation}<ArrowRight size={16} /></a>
      </section>
    </div>
  );
}
