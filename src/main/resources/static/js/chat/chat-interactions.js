import { addEmailContextMessage } from './chat-rendering.js';

/** @import { ComposerChatInstance } from './composer-chat.js' */
/** @typedef {{ contextId: unknown, contextForAI?: unknown, subject?: unknown, from?: unknown, date?: unknown, dateIso?: unknown, parsedMarkdown?: unknown, parsedPlain?: unknown }} ParsedChatEmail */
/** @typedef {{ type?: unknown, phase?: unknown, displayLabel?: unknown }} ReasoningEvent */

/** @param {ComposerChatInstance} chat */
export function initializeEventListeners(chat) {
    chat.sendButton?.addEventListener('click', () => void chat.sendMessage());
    chat.messageInput?.addEventListener('keypress', (event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void chat.sendMessage();
        }
    });

    if (chat.fileInput && window.Composer?.FileUploadHandler) {
        const dropArea = chat.fileDropArea || document.getElementById('inlineUploadButton');
        if (!dropArea || !(chat.fileInput instanceof HTMLInputElement)) {
            throw new Error('Composer chat upload controls are missing');
        }
        new window.Composer.FileUploadHandler({
            dropArea,
            fileInput: chat.fileInput,
            onFileSelected: (file) => void handleFileUpload(chat, file),
            validExtensions: ['.eml', '.msg', '.txt']
        });
    }

    initializeThinkingDropdown(chat);
    initializeJsonToggle(chat);
    updateThinkingControls(chat);
    resetReasoningState(chat);
}

/** @param {ComposerChatInstance} chat */
function initializeThinkingDropdown(chat) {
    const button = document.getElementById('thinkingMenuButton');
    const menu = document.getElementById('thinkingMenu');
    const label = document.getElementById('thinkingMenuLabel');
    if (!button || !menu) {
        return;
    }

    /** @param {boolean} open */
    const setOpen = (open) => {
        if (open) {
            const rect = button.getBoundingClientRect();
            const spaceBelow = window.innerHeight - rect.bottom;
            const menuHeight = 240;
            if (spaceBelow >= menuHeight || spaceBelow > rect.top) {
                menu.style.top = rect.bottom + 8 + 'px';
                menu.style.bottom = 'auto';
            } else {
                menu.style.bottom = window.innerHeight - rect.top + 8 + 'px';
                menu.style.top = 'auto';
            }
            menu.style.left = rect.left + 'px';
            menu.classList.remove('hidden');
        } else {
            menu.classList.add('hidden');
        }
        button.setAttribute('aria-expanded', String(open));
        const chevron = button.querySelector('svg');
        if (!chevron) {
            throw new Error('Composer thinking menu chevron is missing');
        }
        chevron.style.transform = open ? 'rotate(180deg)' : 'rotate(0)';
    };

    button.addEventListener('click', (event) => {
        event.stopPropagation();
        setOpen(button.getAttribute('aria-expanded') !== 'true');
    });
    document.addEventListener('click', (event) => {
        const target = event.target instanceof Node ? event.target : null;
        if (!menu.contains(target) && !button.contains(target)) {
            setOpen(false);
        }
    });
    window.addEventListener('resize', () => {
        if (button.getAttribute('aria-expanded') === 'true') {
            setOpen(true);
        }
    });

    menu.querySelectorAll('button[data-reasoning-effort]').forEach((option) => {
        option.addEventListener('click', () => {
            updateThinkingMode(chat, option.getAttribute('data-reasoning-effort'));
            menu.querySelectorAll('button').forEach((menuOption) => menuOption.classList.remove('bg-slate-100'));
            option.classList.add('bg-slate-100');
            setOpen(false);
        });
    });

    chat.refreshThinkingMenuLabel = () => {
        if (!label) {
            return;
        }
        const effort = chat.thinkingLevel;
        if (!effort) {
            label.textContent = 'Thinking: Default';
            return;
        }
        label.textContent = 'Thinking: ' + effort.charAt(0).toUpperCase() + effort.slice(1);
    };
    chat.refreshThinkingMenuLabel();
}

/** @param {ComposerChatInstance} chat */
function initializeJsonToggle(chat) {
    if (!chat.jsonToggleButton) {
        return;
    }
    chat.jsonToggleButton.addEventListener('click', () => {
        chat.jsonOutput = !chat.jsonOutput;
        updateJsonToggleButton(chat);
        if (chat.thinkingEnabled === false) {
            resetReasoningState(chat);
        }
    });
    updateJsonToggleButton(chat);
}

/** @param {ComposerChatInstance} chat */
function updateJsonToggleButton(chat) {
    if (!chat.jsonToggleButton) {
        return;
    }
    const isOn = Boolean(chat.jsonOutput);
    chat.jsonToggleButton.textContent = isOn ? 'JSON Output: On' : 'JSON Output: Off';
    const enabledClasses = /** @type {const} */ (['bg-slate-900', 'text-white', 'border-slate-900']);
    const disabledClasses = /** @type {const} */ (['bg-white', 'text-slate-700', 'border-slate-300']);
    chat.jsonToggleButton.classList.toggle(enabledClasses[0], isOn);
    chat.jsonToggleButton.classList.toggle(enabledClasses[1], isOn);
    chat.jsonToggleButton.classList.toggle(enabledClasses[2], isOn);
    chat.jsonToggleButton.classList.toggle(disabledClasses[0], !isOn);
    chat.jsonToggleButton.classList.toggle(disabledClasses[1], !isOn);
    chat.jsonToggleButton.classList.toggle(disabledClasses[2], !isOn);
}

/** @param {ComposerChatInstance} chat @param {File} file */
async function handleFileUpload(chat, file) {
    showUploadStatus(chat, '<div class="upload-status upload-status--info">Uploading and parsing file...</div>');
    const composer = window.Composer;
    if (!composer) throw new Error('Chat formatting is unavailable.');
    try {
        if (!composer.parseEmailFile) {
            throw new Error('The chat file parser is unavailable.');
        }
        const parsedEmail = await composer.parseEmailFile(file, chat.config.uiNonce);
        if (parsedEmail == null) {
            throw new Error('The server did not return a parsed email.');
        }
        if (typeof parsedEmail !== 'object' || !('contextId' in parsedEmail) || !parsedEmail.contextId) {
            throw new Error('Server did not provide a contextId for the uploaded file');
        }
        chat.currentEmailContext = parsedEmail;
        showUploadStatus(chat, '<div class="upload-status upload-status--success">Context uploaded and parsed successfully!</div>');
        enableChat(chat);
        addEmailContextMessage(chat, parsedEmail);
    } catch (error) {
        const uploadError = error instanceof Error || error instanceof DOMException ? error.message : undefined;
        const message = composer.escapeHtml(uploadError || 'Unknown error');
        showUploadStatus(chat, '<div class="upload-status upload-status--error">Failed to upload file: ' + message + '</div>');
    }
    enableChat(chat);
}

/** @param {ComposerChatInstance} chat @param {string} html */
function showUploadStatus(chat, html) {
    if (!chat.uploadStatus) {
        return;
    }
    chat.uploadStatus.innerHTML = html;
    chat.uploadStatus.classList.toggle('hidden', !html);
}

/** @param {ComposerChatInstance} chat @param {string | null} selectedEffort */
function updateThinkingMode(chat, selectedEffort) {
    const disabledEffort = chat.config.disabledReasoningEffort;
    const normalizedEffort = (selectedEffort || disabledEffort).toLowerCase();
    chat.thinkingEnabled = normalizedEffort !== disabledEffort;
    chat.thinkingLevel = normalizedEffort;
    updateThinkingControls(chat);
    chat.refreshThinkingMenuLabel();
    if (chat.thinkingEnabled === false) {
        resetReasoningState(chat);
    }
}

/** @param {ComposerChatInstance} chat */
export function updateThinkingControls(chat) {
    const enabled = !chat.messageInput?.disabled;
    chat.refreshThinkingMenuLabel();
    if (chat.thinkingStatus) {
        chat.thinkingStatus.classList.toggle('hidden', !enabled);
        if (enabled) {
            renderThinkingStatus(chat);
        }
    }
}

/** @param {ComposerChatInstance} chat */
function enableChat(chat) {
    chat.messageInput.disabled = false;
    chat.sendButton.disabled = false;
    chat.messageInput.placeholder = 'Ask me anything about this email...';
    updateThinkingControls(chat);
}

/** @param {ComposerChatInstance} chat @param {string} message @param {boolean} jsonOutput */
export function buildChatPayload(chat, message, jsonOutput) {
    const contextId = chat.currentEmailContext?.contextId || null;
    /** @type {{ message: string, conversationId: ComposerChatInstance['conversationId'], maxResults: number, contextId: ParsedChatEmail['contextId'], jsonOutput: boolean, thinkingEnabled?: boolean, thinkingLevel?: string, emailContext?: ParsedChatEmail['contextForAI'] }} */
    const payload = {
        message,
        conversationId: chat.conversationId,
        maxResults: chat.defaultMaxResults,
        contextId,
        jsonOutput: Boolean(jsonOutput)
    };
    if (typeof chat.thinkingEnabled === 'boolean') {
        payload.thinkingEnabled = chat.thinkingEnabled;
    }
    if (chat.thinkingLevel) {
        payload.thinkingLevel = chat.thinkingLevel;
    }
    const rawContext = chat.currentEmailContext?.contextForAI;
    if (contextId && rawContext) {
        if (typeof rawContext === 'string' || Array.isArray(rawContext)) {
            /** @type {string | unknown[]} */
            const context = rawContext;
            payload.emailContext = context.length > chat.maxEmailContextChars
                ? context.slice(0, chat.maxEmailContextChars) : context;
        } else if (typeof rawContext === 'object' && 'length' in rawContext &&
            Number(rawContext.length) > chat.maxEmailContextChars) {
            throw new Error('The email context cannot be shortened.');
        } else {
            payload.emailContext = rawContext;
        }
    }
    return payload;
}

/** @param {ComposerChatInstance} chat @param {ReasoningEvent | null} message */
export function updateStreamState(chat, message) {
    if (!message?.type || !message.phase) {
        return;
    }
    chat.thinkingActive = true;
    renderThinkingStatus(chat, message);
}

/** @param {ComposerChatInstance} chat @param {ReasoningEvent} [message] */
function renderThinkingStatus(chat, message = {}) {
    if (!chat.thinkingStatus) {
        return;
    }
    if (!chat.thinkingActive) {
        chat.thinkingStatus.textContent = chat.thinkingEnabled === false
            ? 'Thinking disabled for faster responses.'
            : 'Using the default reasoning effort.';
        return;
    }
    const label = message.displayLabel || 'Reasoning…';
    if (typeof label !== 'string') {
        throw new Error('Composer reasoning label is not text');
    }
    chat.thinkingStatus.textContent = label.trim();
}

/** @param {ComposerChatInstance} chat */
export function resetReasoningState(chat) {
    chat.thinkingActive = false;
    if (chat.thinkingStatus) {
        chat.thinkingStatus.textContent = chat.thinkingEnabled === false
            ? 'Thinking disabled for faster responses.'
            : 'Using the default reasoning effort.';
    }
}
