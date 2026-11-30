<script lang="ts">
  import { SITE_URL } from "../siteUrl.js";
  import { t } from "../wording.js";
  import EmptyState from "./EmptyState.svelte";

  let { locale }: { locale: string } = $props();

  const SITE_MARK = "\u0001";
  const [before = "", after = ""] = $derived(
    t(locale, "unavailableText", { site: SITE_MARK }).split(SITE_MARK),
  );
</script>

<main class="unavailable">
  <EmptyState title={t(locale, "unavailableTitle")}>
    <p>{before}<a href={SITE_URL} target="_blank" rel="noopener">Réfugiés.info</a>{after}</p>
  </EmptyState>
</main>

<style>
  .unavailable {
    container: widget / inline-size;
    background: var(--background-default-grey);
  }

  a {
    color: var(--text-action-high-blue-france);
  }
</style>
