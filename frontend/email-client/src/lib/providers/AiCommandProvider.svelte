<script context="module">
  import { getContext } from 'svelte';

  /** @import { SelectedEmailResolver } from '../services/conversationLedger' */
  /**
   * @typedef {object} AiCommandContext
   * @property {ReturnType<typeof import('../services/aiCatalog').catalogStore>} catalog
   * @property {() => ReturnType<typeof import('../services/aiCatalog').ensureCatalogLoaded>} ensureCatalog
   * @property {typeof import('../services/clientDiagnosticsService').windowNoticeStore} windowNoticeStore
   * @property {(getSelectedEmail: SelectedEmailResolver) => {
   *   aiClient: ReturnType<typeof import('../services/aiCommandClient').createAiCommandClient>,
   *   journeyStore: ReturnType<typeof import('../services/aiJourneyStore').createAiJourneyStore>,
   *   conversationLedger: ReturnType<typeof import('../services/conversationLedger').createConversationLedger>
   * }} createAiCommandService
   */
  export const AI_COMMAND_CONTEXT = Symbol('ai-command-context');

  export function useAiCommandContext() {
    /** @type {AiCommandContext | undefined} */
    const context = getContext(AI_COMMAND_CONTEXT);
    if (!context) {
      throw new Error('AiCommandProvider context not found.');
    }
    return context;
  }
</script>

<script>
  // @ts-check
  import { onMount, setContext } from 'svelte';
  import { catalogStore, hydrateCatalog, ensureCatalogLoaded } from '../services/aiCatalog';
  import { createAiJourneyStore } from '../services/aiJourneyStore';
  import { createConversationLedger } from '../services/conversationLedger';
  /** @import { ClientWarningDetail } from '../services/sessionNonceClient' */
  import { createAiCommandClient } from '../services/aiCommandClient';
  import { windowNoticeStore, processClientWarning } from '../services/clientDiagnosticsService';
  import { initializeUiNonce, startChatHeartbeat, CLIENT_WARNING_EVENT } from '../services/sessionNonceClient';

  /** @type {Partial<import('../schemas/bootstrapSchemas').EmailClientBootstrap>} */
  export let bootstrap = {};

  hydrateCatalog(bootstrap.aiFunctions || null);
  initializeUiNonce(bootstrap.uiNonce || null);

  const catalog = catalogStore();
  const ensureCatalog = () => ensureCatalogLoaded(bootstrap.aiFunctions || null);

  /** @param {SelectedEmailResolver} getSelectedEmail */
  function createAiCommandService(getSelectedEmail) {
    const journeyStore = createAiJourneyStore();
    const conversationLedger = createConversationLedger(getSelectedEmail);
    const aiClient = createAiCommandClient({
      ensureCatalogLoaded: ensureCatalog,
      journeyStore,
      conversationLedger
    });
    return {
      aiClient,
      journeyStore,
      conversationLedger
    };
  }

  setContext(AI_COMMAND_CONTEXT, {
    catalog,
    ensureCatalog,
    windowNoticeStore,
    createAiCommandService
  });

  onMount(() => {
    const stopHeartbeat = startChatHeartbeat();
    /** @param {Event & { detail?: ClientWarningDetail }} event */
    const handler = (event) => {
      const { error, ...warning } = event?.detail || {};
      processClientWarning(error instanceof Error ? { ...warning, error } : warning);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(CLIENT_WARNING_EVENT, handler);
    }
    return () => {
      stopHeartbeat();
      if (typeof window !== 'undefined') {
        window.removeEventListener(CLIENT_WARNING_EVENT, handler);
      }
    };
  });
</script>

<slot />
