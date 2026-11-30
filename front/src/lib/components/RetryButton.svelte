<script lang="ts">
  import { t } from "../wording.js";

  let { locale, onclick }: { locale: string; onclick: () => void } = $props();
</script>

<button type="button" class="retry" {onclick}>{t(locale, "retry")}</button>

<style>
  .retry {
    align-self: center;
    padding: 8px 24px;
    border: 1px solid var(--text-action-high-blue-france);
    background: var(--background-default-grey);
    font-size: 16px;
    line-height: 24px;
    font-weight: 500;
    color: var(--text-action-high-blue-france);
    cursor: pointer;
  }

  .retry:hover {
    background: var(--background-alt-blue-france);
  }
</style>
