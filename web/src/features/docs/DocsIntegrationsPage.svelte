<script lang="ts">
  import { ArrowRight, ExternalLink } from '@lucide/svelte';
  import { t, type Locale } from '../../lib/i18n';
  import { docsCopy } from './docsCopy';
  import DocsCodeBlock from './DocsCodeBlock.svelte';

  let { locale }: { locale: Locale } = $props();
  const copy = $derived(docsCopy(locale));
</script>

<div class="docs-page docs-article-page docs-integrations-page">
  <header class="docs-article-heading">
    <div class="docs-kicker"><span class="docs-kicker-line"></span>{copy.integrations.eyebrow}</div>
    <h1>{copy.integrations.title}</h1>
    <p>{copy.integrations.intro}</p>
  </header>

  <section class="docs-section">
    <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>01</span><h2>{copy.integrations.connectionTitle}</h2><p>{copy.integrations.connectionBody}</p></div>
    <div class="docs-table-wrap"><table class="docs-table"><tbody>{#each copy.integrations.connectionFields as field}<tr><td>{field.label}</td><td><code>{field.value}</code></td></tr>{/each}</tbody></table></div>
    <div class="docs-callout"><strong>{copy.integrations.compatibilityNote}</strong></div>
  </section>

  <section class="docs-section">
    <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>02</span><h2>{copy.integrations.title}</h2><p>{t(locale, 'Jump to')}</p></div>
    <div class="docs-guide-grid">
      {#each copy.integrations.guides as guide (guide.id)}
        <article class="docs-guide-card" id={guide.id}>
          <div class="docs-guide-card-head"><span class="docs-flow-number">{String(guide.title.length).padStart(2, '0')}</span><div><h3>{guide.title}</h3><p>{guide.summary}</p></div></div>
          {#if guide.fields?.length}<div class="docs-table-wrap"><table class="docs-table"><tbody>{#each guide.fields as field}<tr><td>{field.label}</td><td><code>{field.value}</code></td></tr>{/each}</tbody></table></div>{/if}
          <ol>{#each guide.steps as step}<li>{step}</li>{/each}</ol>
          {#if guide.code}<DocsCodeBlock sample={guide.code} copyLabel={copy.shell.copy} copiedLabel={copy.shell.copied} copyFailedLabel={copy.shell.copyFailed} />{/if}
          {#if guide.note}<div class="docs-inline-note"><ExternalLink size={15} /><span>{guide.note}</span></div>{/if}
        </article>
      {/each}
    </div>
  </section>

  <section class="docs-section">
    <div class="docs-section-heading"><span class="docs-kicker"><span class="docs-kicker-line"></span>03</span><h2>{copy.integrations.troubleshootingTitle}</h2></div>
    <div class="docs-troubleshooting">{#each copy.integrations.troubleshooting as item}<div class="docs-trouble-card"><strong>{item.title}</strong><p>{item.body}</p></div>{/each}</div>
  </section>

  <section class="docs-next-card"><div><span class="docs-kicker"><ArrowRight size={14} /></span><h2>{t(locale, 'Next')}</h2><p>{copy.integrations.title}</p></div><a class="docs-primary-button" href="/docs/reference">{t(locale, 'API reference')} <ArrowRight size={16} /></a></section>
</div>
