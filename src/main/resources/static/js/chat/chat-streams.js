import { resetReasoningState, updateStreamState } from './chat-interactions.js';
import { applyMarkdownEnhancements, scrollIfAtBottom } from './chat-rendering.js';
import { readSseEvents, SseEventRouter } from './chat-sse.js';

/** @import { ComposerChatInstance } from './composer-chat.js' */
/** @import { buildChatPayload } from './chat-interactions.js' */
/** @typedef {ReturnType<typeof buildChatPayload>} ChatStreamPayload */
/** @typedef {{ isJsonMode: boolean, html: string, jsonBuffer: string, firstToken: boolean, jsonPre: HTMLPreElement | null, conversationId: ComposerChatInstance['conversationId'], finished: boolean }} ChatStreamState */
/** @typedef {{ sanitizedHtml?: unknown, sanitizedHTML?: unknown, renderedHtml?: unknown, renderedHTML?: unknown, rawMarkdown?: unknown, response?: unknown, message?: unknown, conversationId?: unknown }} ChatResponse */
/** @typedef {{ conversationId?: unknown, jsonOutput?: unknown }} ChatStreamMetadata */

/** @param {ComposerChatInstance} chat */
function requestHeaders(chat) {
    return {
        'Content-Type': 'application/json',
        'X-UI-Request': chat.config.uiNonce
    };
}

/** @param {ComposerChatInstance} chat @param {Response} response */
function updateTimeoutHint(chat, response) {
    const timeoutHint = response.headers.get('X-Stream-Timeout-Hint');
    if (!timeoutHint) {
        return;
    }
    const parsed = Number.parseInt(timeoutHint, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
        chat.streamTimeoutMs = parsed;
    }
}

/** @param {ComposerChatInstance} chat @param {HTMLElement} target @param {string} rawText */
function renderJsonResult(chat, target, rawText) {
    const preformatted = document.createElement('pre');
    preformatted.className = chat.jsonPreClass;
    if (rawText) {
        try {
            preformatted.textContent = JSON.stringify(/** @type {unknown} */ (JSON.parse(rawText)), null, 2);
        } catch (_) {
            preformatted.textContent = rawText;
        }
    } else {
        preformatted.textContent = '{ }';
    }
    target.innerHTML = '';
    target.appendChild(preformatted);
}

/** @param {ComposerChatInstance} chat @param {ChatStreamPayload} payload @param {HTMLElement} target */
export async function sendChatRequest(chat, payload, target) {
    const response = await fetch('/api/chat', {
        method: 'POST',
        headers: requestHeaders(chat),
        body: JSON.stringify(payload)
    });
    if (!response.ok) {
        throw new Error('HTTP ' + response.status);
    }

    /** @type {unknown} */
    const responseBody = await response.json();
    if (responseBody == null) {
        throw new Error('The server did not return a chat response.');
    }
    /** @type {ChatResponse} */
    const chatResponse = typeof responseBody === 'object' ? responseBody : {};
    const html = chatResponse.sanitizedHtml || chatResponse.sanitizedHTML ||
        chatResponse.renderedHtml || chatResponse.renderedHTML || '';
    const markdown = chatResponse.rawMarkdown || chatResponse.response || chatResponse.message || '';
    if (typeof html !== 'string' || typeof markdown !== 'string') {
        throw new Error('The chat response HTML and Markdown must be text.');
    }
    const renderedHtml = html.trim();
    const rawText = markdown.trim();
    if (payload.jsonOutput) {
        renderJsonResult(chat, target, rawText);
    } else {
        if (renderedHtml) {
            target.innerHTML = renderedHtml;
        } else {
            const composer = window.Composer;
            if (!composer) throw new Error('Chat formatting is unavailable.');
            target.innerHTML = composer.renderMarkdown(rawText || 'I received your message about the email.');
        }
        applyMarkdownEnhancements(target);
    }
    if (chatResponse.conversationId) {
        chat.conversationId = chatResponse.conversationId;
    }
}

/** @param {ComposerChatInstance} chat @param {ChatStreamPayload} payload @param {HTMLElement} target @param {ChatStreamState} state */
function finalizeStream(chat, payload, target, state) {
    if (state.isJsonMode && state.jsonPre) {
        try {
            state.jsonPre.textContent = JSON.stringify(/** @type {unknown} */ (JSON.parse(state.jsonBuffer)), null, 2);
        } catch (_) {
            state.jsonPre.textContent = state.jsonBuffer || '{ }';
        }
    } else if (state.isJsonMode && state.jsonBuffer) {
        renderJsonResult(chat, target, state.jsonBuffer);
    } else if (!state.isJsonMode && state.html) {
        target.innerHTML = state.html;
    } else {
        const composer = window.Composer;
        if (!composer) throw new Error('Chat formatting is unavailable.');
        target.innerHTML = composer.renderMarkdown(
            state.isJsonMode ? 'No response received.' : "I don't have a response to that."
        );
    }
    if (!state.isJsonMode) applyMarkdownEnhancements(target);
    chat.conversationId = state.conversationId || payload.conversationId || chat.conversationId;
    resetReasoningState(chat);
    state.finished = true;
}

/** @param {ComposerChatInstance} chat @param {ChatStreamPayload} payload @param {HTMLElement} target @param {ChatStreamState} state @param {boolean} allowJson */
function createRouter(chat, payload, target, state, allowJson) {
    const events = chat.config.sseEvents;
    return new SseEventRouter()
        .on(events.METADATA, (raw) => {
            if (!raw) {
                return;
            }
            try {
                /** @type {unknown} */
                const metadataBody = JSON.parse(raw);
                if (metadataBody === null) {
                    throw new Error('The server did not return chat stream metadata.');
                }
                if (typeof metadataBody !== 'object') return;
                /** @type {ChatStreamMetadata} */
                const metadata = metadataBody;
                state.conversationId = metadata.conversationId || state.conversationId;
                if (allowJson && metadata.jsonOutput !== undefined) {
                    state.isJsonMode = Boolean(metadata.jsonOutput);
                }
            } catch (error) {
                throw new Error('Composer received malformed stream metadata', { cause: error });
            }
        })
        .on(events.RENDERED_HTML, (chunk) => {
            if (chunk == null || state.isJsonMode) {
                return;
            }
            if (state.firstToken) {
                target.innerHTML = '<div class="phase-badge phase-streaming">Streaming...</div>';
                state.firstToken = false;
            }
            state.html += chunk || '';
            target.innerHTML = state.html + '<span class="streaming-cursor">|</span>';
            scrollIfAtBottom(chat);
        })
        .on(events.RAW_JSON, (chunk) => {
            if (!allowJson || chunk == null || !state.isJsonMode) {
                return;
            }
            state.jsonBuffer += chunk;
            if (state.firstToken) {
                target.innerHTML =
                    '<div class="phase-badge phase-streaming">Streaming JSON...</div><pre class="' +
                    chat.jsonPreClass + '"></pre>';
                state.jsonPre = target.querySelector('pre');
                state.firstToken = false;
            }
            if (state.jsonPre) {
                state.jsonPre.textContent = state.jsonBuffer;
            }
            scrollIfAtBottom(chat);
        })
        .on(events.REASONING, (raw) => {
            if (!raw) {
                return;
            }
            try {
                /** @type {unknown} */
                const reasoningEvent = JSON.parse(raw);
                updateStreamState(chat, typeof reasoningEvent === 'object' ? reasoningEvent : null);
            } catch (error) {
                throw new Error('Composer received a malformed reasoning event', { cause: error });
            }
        })
        .on(events.ERROR, (message) => {
            throw new Error(message || 'Stream error occurred');
        })
        .on(events.DONE, () => finalizeStream(chat, payload, target, state));
}

/** @param {ComposerChatInstance} chat @param {string} endpoint @param {ChatStreamPayload} payload @param {HTMLElement} target @param {AbortSignal} signal @param {boolean} allowJson */
export async function streamResponse(chat, endpoint, payload, target, signal, allowJson) {
    const response = await fetch(endpoint, {
        method: 'POST',
        headers: requestHeaders(chat),
        body: JSON.stringify(payload),
        signal
    });
    if (!response.ok) {
        throw new Error('HTTP ' + response.status);
    }
    updateTimeoutHint(chat, response);

    /** @type {ChatStreamState} */
    const state = {
        isJsonMode: allowJson && Boolean(payload.jsonOutput),
        html: '',
        jsonBuffer: '',
        firstToken: true,
        jsonPre: null,
        conversationId: null,
        finished: false
    };
    const router = createRouter(chat, payload, target, state, allowJson);
    await readSseEvents(response, router, () => state.finished);
    if (!state.finished) {
        finalizeStream(chat, payload, target, state);
    }
}
