<script>
  import { createEventDispatcher } from 'svelte';
  import EmailActionToolbar from './EmailActionToolbar.svelte';
  import EmailDetailView from './EmailDetailView.svelte';

  /** @import { ActionMenuOption } from './constants/catalogActions' */
  /** @import { MailboxMoveTarget } from './constants/mailboxMoveTargets' */
  /** @import { AiFunctionSummary, AiFunctionVariantSummary } from './schemas/catalogSchemas' */
  /**
   * @typedef {object} ToolbarDetails
   * @property {{ targetFolderId: MailboxMoveTarget['id'] }} move
   * @property {{ key: AiFunctionSummary['key'], variantKey?: AiFunctionVariantSummary['key'] }} commandSelect
   * @property {{ option: ActionMenuOption }} actionSelect
   * @property {{ open: boolean }} actionMenuToggle
   * @property {{ label: string }} comingSoon
   */

  /** @type {import('./services/emailUtils').FrontendEmailMessage | null} */
  export let email = null;
  /** @type {{ key: string, meta: AiFunctionSummary }[]} */
  export let commands = [];
  /** @type {ActionMenuOption[]} */
  export let actionMenuOptions = [];
  export let actionMenuLoading = false;
  export let compactActions = false;
  export let currentFolderId = 'inbox';
  export let pendingMove = false;
  /** @type {typeof import('./services/emailFormatting').escapeHtmlContent} */
  export let escapeHtmlFn = (value) => value ?? '';
  /** @type {typeof import('./services/emailFormatting').formatFullTimestamp} */
  export let formatFullDateFn = () => '';
  /** @type {typeof import('./services/emailFormatting').renderMarkdownContent} */
  export let renderMarkdownFn = (value) => value ?? '';

  const dispatch = createEventDispatcher();
  /** @type {((detail: undefined) => void) | null} */
  export let onBack = null;
  /** @type {((event: { detail: undefined }) => void) | null} */
  export let onToggleMenu = null;
  /** @type {((detail: undefined) => void) | null} */
  export let onReply = null;
  /** @type {((detail: undefined) => void) | null} */
  export let onForward = null;
  /** @type {((detail: undefined) => void) | null} */
  export let onArchive = null;
  /** @type {((detail: undefined) => void) | null} */
  export let onDelete = null;
  /** @type {((event: { detail: ToolbarDetails['move'] }) => void) | null} */
  export let onMove = null;
  /** @type {((event: { detail: ToolbarDetails['commandSelect'] }) => void) | null} */
  export let onCommandSelect = null;
  /** @type {((event: { detail: ToolbarDetails['actionSelect'] }) => void) | null} */
  export let onActionSelect = null;
  /** @type {((event: { detail: ToolbarDetails['actionMenuToggle'] }) => void) | null} */
  export let onActionMenuToggle = null;
  /** @type {((event: { detail: ToolbarDetails['comingSoon'] }) => void) | null} */
  export let onComingSoon = null;

  /**
   * @typedef {{ [Name in keyof ToolbarDetails]: [eventName: Name, detail: ToolbarDetails[Name]] }[keyof ToolbarDetails]
   *   | [eventName: 'back' | 'toggleMenu' | 'reply' | 'forward' | 'archive' | 'delete', detail?: undefined]} SheetEmission
   */
  /** @param {SheetEmission} emission */
  function emit(...[eventName, detail]) {
    dispatch(eventName, detail);
    switch (eventName) {
      case 'back':
        onBack?.(detail);
        break;
      case 'toggleMenu':
        onToggleMenu?.({ detail });
        break;
      case 'reply':
        onReply?.(detail);
        break;
      case 'forward':
        onForward?.(detail);
        break;
      case 'archive':
        onArchive?.(detail);
        break;
      case 'delete':
        onDelete?.(detail);
        break;
      case 'move':
        onMove?.({ detail });
        break;
      case 'commandSelect':
        onCommandSelect?.({ detail });
        break;
      case 'actionSelect':
        onActionSelect?.({ detail });
        break;
      case 'actionMenuToggle':
        onActionMenuToggle?.({ detail });
        break;
      case 'comingSoon':
        onComingSoon?.({ detail });
        break;
      default:
        break;
    }
  }

  function handleBack() {
    emit('back');
  }
</script>

{#if email}
  <div class="mobile-detail-sheet">
    <div class="mobile-detail-sheet__body">
      <div class="mobile-detail-sheet__toolbar">
        <EmailActionToolbar
          email={email}
          commands={commands}
          actionMenuOptions={actionMenuOptions}
          actionMenuLoading={actionMenuLoading}
          mobile={true}
          compactActions={compactActions}
          currentFolderId={currentFolderId}
          pendingMove={pendingMove}
          escapeHtmlFn={escapeHtmlFn}
          formatFullDateFn={formatFullDateFn}
          showBackButton={true}
          on:back={handleBack}
          on:reply={() => emit('reply')}
          on:forward={() => emit('forward')}
          on:archive={() => emit('archive')}
          on:delete={() => emit('delete')}
          on:move={(/** @type {CustomEvent<ToolbarDetails['move']>} */ event) => emit('move', event?.detail)}
          on:commandSelect={(/** @type {CustomEvent<ToolbarDetails['commandSelect']>} */ event) => emit('commandSelect', event?.detail)}
          on:actionSelect={(/** @type {CustomEvent<ToolbarDetails['actionSelect']>} */ event) => emit('actionSelect', event?.detail)}
          on:actionMenuToggle={(/** @type {CustomEvent<ToolbarDetails['actionMenuToggle']>} */ event) => emit('actionMenuToggle', event?.detail)}
          on:comingSoon={(/** @type {CustomEvent<ToolbarDetails['comingSoon']>} */ event) => emit('comingSoon', event?.detail)}
        />
      </div>
      <EmailDetailView
        email={email}
        mobile={true}
        tablet={false}
        desktop={false}
        wide={false}
        renderMarkdownFn={renderMarkdownFn}
      />
    </div>
  </div>
{/if}

<style>
  /**
   * Mobile detail sheet mirrors Compose/Ai sheets so reading view shares the same solid white background.
   * @usage - Rendered from App.svelte when mobile detail overlay is visible
   * @related - ComposeMobileSheet.svelte, AiSummaryMobileSheet.svelte
   */
  .mobile-detail-sheet {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: flex;
    flex-direction: column;
    background: #ffffff;
  }

  @supports (padding: env(safe-area-inset-top)) {
    .mobile-detail-sheet {
      padding-top: env(safe-area-inset-top);
      padding-right: env(safe-area-inset-right);
      padding-bottom: env(safe-area-inset-bottom);
      padding-left: env(safe-area-inset-left);
    }
  }


  .mobile-detail-sheet__body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem 0.75rem 0;
    min-height: 0;
    overflow-y: auto;
    background: white;
  }

  .mobile-detail-sheet__toolbar {
    padding-top: 0.25rem;
  }
</style>
