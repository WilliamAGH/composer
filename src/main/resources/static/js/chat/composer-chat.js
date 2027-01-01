/// <reference path="../../../../../../frontend/email-client/src/lib/services/emailFormatting.ts" />

import {
    buildChatPayload,
    initializeEventListeners,
    updateThinkingControls
} from './chat-interactions.js';
import {
    addMessage,
    applyMarkdownEnhancements
} from './chat-rendering.js';
import {
    sendChatRequest,
    streamResponse
} from './chat-streams.js';

/** @import { ParsedChatEmail } from './chat-interactions.js' */
/** @typedef {Readonly<{ sseEvents: Readonly<{ METADATA: string, RENDERED_HTML: string, RAW_JSON: string, REASONING: string, ERROR: string, DONE: string }>, disabledReasoningEffort: string, uiNonce: string }>} ComposerChatConfig */

/** @param {unknown} error */
function isAbortError(error) {
    return (error instanceof Error || error instanceof DOMException) && error.name === 'AbortError';
}
/** @typedef {ComposerChat} ComposerChatInstance */

class ComposerChat {
    /** @param {ComposerChatConfig | undefined} config */
    constructor(config) {
        if (!config) throw new Error('Chat configuration is missing.');
        const messages = document.getElementById('messages');
        const messageInput = document.getElementById('messageInput');
        const sendButton = document.getElementById('sendButton');
        if (!messages || !(messageInput instanceof HTMLTextAreaElement) || !(sendButton instanceof HTMLButtonElement)) {
            throw new Error('The chat message controls are missing.');
        }
        this.config = config;
        this.messages = messages;
        this.messageInput = messageInput;
        this.sendButton = sendButton;
        this.fileDropArea = document.getElementById('fileDropArea');
        this.fileInput = document.getElementById('fileInput') || document.getElementById('inlineFileInput');
        this.uploadStatus = document.getElementById('uploadStatus');
        /** @type {ParsedChatEmail | null} */
        this.currentEmailContext = null;
        /** @type {unknown} */
        this.conversationId = null;
        /** @type {AbortController | null} */
        this.activeStreamController = null;
        this.isStreaming = false;
        this.thinkingActive = false;
        this.thinkingStatus = document.getElementById('thinkingStatus');
        /** @type {boolean | null} */
        this.thinkingEnabled = null;
        /** @type {string | null} */
        this.thinkingLevel = null;
        this.jsonToggleButton = document.getElementById('jsonToggleButton');
        this.jsonOutput = false;
        this.jsonPreClass =
            'w-full whitespace-pre-wrap font-mono text-sm leading-relaxed bg-slate-900/90 text-slate-100 rounded-2xl border border-slate-800 p-4 shadow-ultra overflow-x-auto';
        this.previewCounter = 0;
        this.streamTimeoutMs = 120000;
        this.maxEmailContextChars = 20000;
        this.defaultMaxResults = 5;
        this.insightsTrigger = '__INSIGHTS_TRIGGER__';
        this.refreshThinkingMenuLabel = () => {};
        initializeEventListeners(this);
        applyMarkdownEnhancements(this.messages);
    }

    /** @param {Parameters<typeof addMessage>[1]} content @param {Parameters<typeof addMessage>[2]} sender */
    addMessage(content, sender) {
        return addMessage(this, content, sender);
    }

    async sendMessage() {
        const message = this.messageInput.value.trim();
        if (!message || this.isStreaming) {
            return;
        }

        this.abortActiveStream();
        this.addMessage(message, 'user');
        this.messageInput.value = '';
        const isJsonMode = this.jsonOutput;
        const assistant = this.addMessage('', 'assistant');
        if (isJsonMode) {
            assistant.innerHTML =
                '<div class="phase-badge phase-streaming">Preparing JSON...</div><pre class="' +
                this.jsonPreClass + '"></pre>';
        } else {
            const phaseLabel = this.thinkingEnabled === false ? 'Parsing your email...' : 'Thinking...';
            assistant.innerHTML =
                '<div class="assistant-thinking relative"><div class="phase-badge phase-thinking">' +
                phaseLabel +
                '</div><div class="thinking-skeleton rounded-xl border border-slate-200 bg-slate-50/80 p-3"><div class="thinking-line"></div><div class="thinking-line"></div><div class="thinking-line short"></div><div class="thinking-cursor-bar"></div></div></div>';
        }

        const payload = buildChatPayload(this, message, isJsonMode);
        await this.runStreamingRequest(
            (signal) => streamResponse(this, '/api/chat/stream', payload, assistant, signal, true),
            async (error) => {
                if (isAbortError(error)) {
                    const composer = window.Composer;
                    if (!composer) throw new Error('Chat formatting is unavailable.');
                    assistant.innerHTML = composer.renderMarkdown('Request timed out. Please try again.');
                    return;
                }
                try {
                    await sendChatRequest(this, payload, assistant);
                } catch (_) {
                    const composer = window.Composer;
                    if (!composer) throw new Error('Chat formatting is unavailable.');
                    assistant.innerHTML =
                        composer.renderMarkdown('Sorry, I encountered an error. Please try again.');
                }
            }
        );
    }

    async triggerInsights() {
        if (this.isStreaming) {
            return;
        }
        this.abortActiveStream();
        const assistant = this.addMessage('', 'assistant');
        assistant.innerHTML =
            '<div class="assistant-thinking relative"><div class="phase-badge phase-thinking">Analyzing email...</div><div class="thinking-skeleton rounded-xl border border-slate-200 bg-slate-50/80 p-3"><div class="thinking-line"></div><div class="thinking-line"></div><div class="thinking-line short"></div><div class="thinking-cursor-bar"></div></div></div>';
        const payload = buildChatPayload(this, this.insightsTrigger, false);
        await this.runStreamingRequest(
            (signal) => streamResponse(this, '/api/chat/insights/stream', payload, assistant, signal, false),
            (error) => {
                const message = isAbortError(error)
                    ? 'Request timed out. Please try again.'
                    : 'Sorry, I encountered an error. Please try again.';
                const composer = window.Composer;
                if (!composer) throw new Error('Chat formatting is unavailable.');
                assistant.innerHTML = composer.renderMarkdown(message);
            }
        );
    }

    abortActiveStream() {
        try {
            this.activeStreamController?.abort();
        } catch (_) {
            // An already-completed browser stream does not need further cleanup.
        }
    }

    /** @param {(signal: AbortSignal) => Promise<void>} request @param {(error: unknown) => void | Promise<void>} onError */
    async runStreamingRequest(request, onError) {
        this.messageInput.disabled = true;
        this.sendButton.disabled = true;
        updateThinkingControls(this);
        this.isStreaming = true;
        this.activeStreamController = new AbortController();
        const timeoutId = setTimeout(() => this.activeStreamController?.abort(), this.streamTimeoutMs);
        try {
            await request(this.activeStreamController.signal);
        } catch (error) {
            await onError(error);
        } finally {
            clearTimeout(timeoutId);
            this.isStreaming = false;
            this.activeStreamController = null;
            this.messageInput.disabled = false;
            this.sendButton.disabled = false;
            updateThinkingControls(this);
            this.messages.scrollTop = this.messages.scrollHeight;
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new ComposerChat(window.ComposerChatConfig);
});
