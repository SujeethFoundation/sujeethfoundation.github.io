/* Sujeeth Foundation standalone chat client.
 * The matching markup is in /chat.html and styles are in /css/sujeeth-chat.css.
 * Attachments remain in this tab's memory; they are never written to local storage.
 *
 * Assistant replies are rendered from a small markdown subset (links, bold,
 * italics, inline code, bullet and numbered lists, headings, paragraphs).
 * Rendering builds DOM nodes with textContent, never innerHTML, and only
 * https: and mailto: link targets are allowed.
 */
(function () {
  "use strict";

  const CHAT_ENDPOINT = "https://sujeethchat-bwbrhgb9f2gbhubt.centralus-01.azurewebsites.net/api/chat";
  const FOLD_ENDPOINT = CHAT_ENDPOINT + "/fold";
  const STREAM_ENDPOINT = CHAT_ENDPOINT + "/stream";
  const WARM_ENDPOINT = CHAT_ENDPOINT + "/health?warm=1";
  // text/plain keeps these POSTs "simple" for CORS, so the browser skips the OPTIONS preflight round trip.
  // The API parses the body as JSON whatever the content type.
  const POST_HEADERS = { "Content-Type": "text/plain;charset=UTF-8" };
  const GREETING = "Hi, I'm the Sujeeth Foundation assistant. I can answer questions about Career Circles and volunteering as a mentor, and help with career questions such as resumes, networking and interviews. Please don't share personal contact details.";
  const SUGGESTIONS = [
    "What is a Career Circle?",
    "How do I become a mentor?",
    "Give me feedback on my resume"
  ];

  const MAX_FILES_PER_MESSAGE = 3;
  const MAX_FILE_BYTES = 5 * 1024 * 1024;
  // The API applies this limit across the 12-message request history, not just one turn.
  const MAX_TOTAL_FILE_BYTES = 7 * 1024 * 1024;
  const MAX_HISTORY_MESSAGES = 12;
  const ALLOWED_EXTENSIONS = new Set([
    "pdf", "txt", "md", "csv", "docx", "pptx", "xlsx"
  ]);

  // Groups: 1 link label, 2 link url, 3 bold, 4 code, 5 italic, 6 bare url.
  const INLINE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s][^*\n]*)\*|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]])/g;

  function makeLink(url, label) {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = label;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  function appendInline(parent, text) {
    let last = 0;
    let match;
    const pattern = new RegExp(INLINE.source, "g");  // one per call: nested calls must not share lastIndex
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      if (match[1]) {
        parent.appendChild(makeLink(match[2], match[1]));
      } else if (match[3]) {
        const strong = document.createElement("strong");
        appendInline(strong, match[3]);  // parse links and italics nested inside bold
        parent.appendChild(strong);
      } else if (match[4]) {
        const code = document.createElement("code");
        code.textContent = match[4];
        parent.appendChild(code);
      } else if (match[5]) {
        const em = document.createElement("em");
        appendInline(em, match[5]);      // parse links nested inside italics
        parent.appendChild(em);
      } else if (match[6]) {
        parent.appendChild(makeLink(match[6], match[6]));
      }
      last = pattern.lastIndex;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function renderMarkdown(text, container) {
    container.textContent = "";
    // Strip Foundry citation markers such as 【4:0†source】 if the agent emits them.
    const lines = String(text)
      .replace(/【[^】]*】/g, "")
      .replace(/\r\n?/g, "\n")
      .split("\n");
    let paragraph = [];
    let list = null;     // the top-level list being built
    let sublist = null;  // a nested list under the last item
    let lastItem = null;

    function flushParagraph() {
      if (!paragraph.length) return;
      const p = document.createElement("p");
      appendInline(p, paragraph.join(" "));
      container.appendChild(p);
      paragraph = [];
    }

    function endList() {
      list = null;
      sublist = null;
      lastItem = null;
    }

    function newList(tag, parent, start) {
      const element = document.createElement(tag);
      if (tag === "ol" && start > 1) element.start = start;  // keep "3." as 3 when the model splits a list
      parent.appendChild(element);
      return element;
    }

    lines.forEach(raw => {
      const indent = raw.match(/^\s*/)[0].replace(/\t/g, "    ").length;
      const line = raw.trim();
      const bullet = line.match(/^[-*\u2022]\s+(.*)/);
      const number = line.match(/^(\d+)[.)]\s+(.*)/);
      const heading = line.match(/^#{1,6}\s+(.*)/);

      if (!line) {  // a blank line keeps a list open; the next line that is not a list item closes it
        flushParagraph();
        return;
      }

      if (bullet || number) {
        flushParagraph();
        const tag = bullet ? "ul" : "ol";
        const body = bullet ? bullet[1] : number[2];
        const start = bullet ? 1 : Number(number[1]);
        const item = document.createElement("li");
        appendInline(item, body);

        if (list && lastItem && indent >= 2) {  // an indented item nests under the one above it
          if (!sublist || sublist.tagName.toLowerCase() !== tag) sublist = newList(tag, lastItem, start);
          sublist.appendChild(item);
          return;
        }
        if (!list || list.tagName.toLowerCase() !== tag) list = newList(tag, container, start);
        sublist = null;
        lastItem = item;
        list.appendChild(item);
        return;
      }

      if (list && lastItem && indent >= 2 && !heading) {  // wrapped text that belongs to the item above
        lastItem.appendChild(document.createTextNode(" "));
        appendInline(lastItem, line);
        return;
      }

      endList();
      if (heading) {
        flushParagraph();
        const p = document.createElement("p");
        const strong = document.createElement("strong");
        appendInline(strong, heading[1]);
        p.appendChild(strong);
        container.appendChild(p);
        return;
      }
      paragraph.push(line);
    });
    flushParagraph();
  }

  function initialize() {
    const transcript = document.getElementById("transcript");
    const form = document.getElementById("composer");
    const input = document.getElementById("message");
    const fileInput = document.getElementById("file-input");
    const pendingFiles = document.getElementById("pending-files");
    const attachButton = document.getElementById("attach");
    const sendButton = document.getElementById("send");
    const restartButton = document.getElementById("restart");
    const closeButton = document.getElementById("close");

    const required = {
      transcript, form, input, fileInput, pendingFiles,
      attachButton, sendButton, restartButton, closeButton
    };
    const missing = Object.entries(required).filter(([, element]) => !element).map(([id]) => id);
    if (missing.length) {
      console.error("Sujeeth chat could not initialize. Missing chat.html elements:", missing.join(", "));
      return;
    }

    let history = [];
    let summary = ""; // notes the API wrote on turns it folded away; sent back with each request
    let foldInFlight = false;
    let epoch = 0;    // bumped on restart, so a summary that arrives for an abandoned conversation is ignored
    let selectedFiles = [];
    let busy = false;
    let suggestionsElement = null;

    // options.markdown: render the text as markdown (assistant replies only).
    function autosize() {
      input.style.height = "auto";
      input.style.height = Math.min(input.scrollHeight, 120) + "px";
    }

    input.addEventListener("input", autosize);
    // The phone keyboard opening or closing resizes this window; keep the newest message in view.
    window.addEventListener("resize", () => { transcript.scrollTop = transcript.scrollHeight; });

    function addMessage(role, text, files, options) {
      const settings = options || {};
      const wrapper = document.createElement("article");
      wrapper.className = "message " + role;

      const bubble = document.createElement("div");
      bubble.className = "bubble";
      const content = document.createElement("div");
      content.className = "bubble-text";
      if (role === "assistant" && settings.markdown) {
        renderMarkdown(text, content);
      } else {
        content.textContent = text;
      }
      bubble.appendChild(content);

      if (files && files.length) {
        const list = document.createElement("div");
        list.className = "message-files";
        files.forEach(file => {
          const item = document.createElement("span");
          item.className = "message-file";
          item.textContent = "Attachment: " + file.name;
          list.appendChild(item);
        });
        bubble.appendChild(list);
      }

      wrapper.appendChild(bubble);
      transcript.appendChild(wrapper);
      transcript.scrollTop = transcript.scrollHeight;
      return wrapper;
    }

    function addSuggestions() {
      suggestionsElement = document.createElement("div");
      suggestionsElement.className = "suggestions";
      SUGGESTIONS.forEach(label => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", () => {
          input.value = label;
          form.requestSubmit();
        });
        suggestionsElement.appendChild(button);
      });
      transcript.appendChild(suggestionsElement);
    }

    function renderGreeting() {
      transcript.textContent = "";
      suggestionsElement = null;
      addMessage("assistant", GREETING);
      addSuggestions();
    }

    function formatBytes(bytes) {
      return bytes < 1024 * 1024
        ? Math.ceil(bytes / 1024) + " KB"
        : (bytes / 1024 / 1024).toFixed(1) + " MB";
    }

    function recentHistoryAttachmentBytes() {
      return history.slice(-(MAX_HISTORY_MESSAGES - 1)).reduce((sum, message) => {
        if (!Array.isArray(message.attachments)) return sum;
        return sum + message.attachments.reduce((fileSum, file) => fileSum + (Number(file.size) || 0), 0);
      }, 0);
    }

    function renderPending() {
      pendingFiles.textContent = "";
      selectedFiles.forEach((file, index) => {
        const chip = document.createElement("span");
        chip.className = "pending-file";

        const label = document.createElement("span");
        label.textContent = file.name + " \u00b7 " + formatBytes(file.size);

        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "\u00d7";
        remove.setAttribute("aria-label", "Remove " + file.name);
        remove.addEventListener("click", () => {
          selectedFiles.splice(index, 1);
          renderPending();
        });

        chip.append(label, remove);
        pendingFiles.appendChild(chip);
      });
    }

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("Could not read " + file.name + "."));
        reader.onload = () => {
          const result = String(reader.result || "");
          const comma = result.indexOf(",");
          if (comma < 0) {
            reject(new Error("Could not encode " + file.name + "."));
            return;
          }
          resolve(result.slice(comma + 1));
        };
        reader.readAsDataURL(file);
      });
    }

    async function encodeFiles(files) {
      const encoded = [];
      for (const file of files) {
        encoded.push({
          name: file.name,
          mime_type: file.type || "",
          size: file.size,
          data: await fileToBase64(file)
        });
      }
      return encoded;
    }

    function setBusy(value) {
      busy = value;
      sendButton.disabled = value;
      attachButton.disabled = value;
      input.disabled = value;
      restartButton.disabled = value;
      sendButton.classList.toggle("busy", value);
    }

    function closeChat() {
      if (window.parent !== window) {
        window.parent.postMessage({ type: "sujeeth-chat-close" }, "*");
      } else {
        window.location.href = "/";
      }
    }

    // Wake the API and load its model client while the visitor reads the greeting and types.
    function warmApi() {
      try {
        fetch(WARM_ENDPOINT, { mode: "no-cors", credentials: "omit", cache: "no-store" }).catch(() => {});
      } catch (error) { /* warming is best effort */ }
    }

    // On a long chat the API asks us to fold older turns into notes. That is a second model call, so it runs here,
    // after the reply is already on screen, instead of making the visitor wait for it.
    function startFold(keepLast) {
      if (foldInFlight || !Number.isInteger(keepLast) || keepLast < 1 || history.length <= keepLast) return;
      const older = history.slice(0, history.length - keepLast);
      const myEpoch = epoch;
      foldInFlight = true;
      fetch(FOLD_ENDPOINT, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        headers: POST_HEADERS,
        body: JSON.stringify({ messages: older.slice(-MAX_HISTORY_MESSAGES), summary })
      })
        .then(response => (response.ok ? response.json() : null))
        .then(data => {
          if (!data || typeof data.summary !== "string" || !data.summary || myEpoch !== epoch) return;
          summary = data.summary;
          // Drop only the turns that were folded. Anything the visitor sent meanwhile stays.
          history = history.filter(message => !older.includes(message));
        })
        .catch(() => { /* the full history keeps working; the API shortens it if it grows */ })
        .finally(() => { foldInFlight = false; });
    }

    const DEFAULT_ERROR = "The assistant is unavailable right now. Please try again in a minute.";

    // Ask for the whole reply at once (/api/chat). Used when streaming is not available.
    async function wholeReply(body, bubbleText) {
      // The reply arrives all at once, so say that work is under way while the visitor waits.
      const timers = [
        setTimeout(() => { bubbleText.textContent = "Working on it\u2026"; }, 3000),
        setTimeout(() => { bubbleText.textContent = "Still working. Longer answers can take a minute."; }, 15000)
      ];
      try {
        const response = await fetch(CHAT_ENDPOINT, {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          headers: POST_HEADERS,
          body
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.reply) throw new Error(data.error || DEFAULT_ERROR);
        return data;
      } finally {
        timers.forEach(clearTimeout);
      }
    }

    // Read the reply as it is written (server-sent events from /api/chat/stream): a status line while the assistant
    // works, then the answer in pieces. The final "done" event carries the whole answer and replaces what was drawn.
    // Throws an error with fallback set when streaming is not available, so the caller can ask for the whole reply.
    async function streamReply(body, bubbleText) {
      let response;
      try {
        response = await fetch(STREAM_ENDPOINT, { method: "POST", mode: "cors", credentials: "omit", headers: POST_HEADERS, body });
      } catch (error) {
        const unavailable = new Error("Streaming is not available.");
        unavailable.fallback = true;
        throw unavailable;
      }
      if (response.status === 404) {
        const missing = new Error("Streaming is not available.");
        missing.fallback = true;
        throw missing;
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || DEFAULT_ERROR);
      }

      let streamed = "";   // answer text received so far
      let lastStatus = "Thinking\u2026";
      let finished = null; // the "done" event
      let live = true;     // false once the final answer is known, so a pending redraw does not replace it
      let drawing = false;

      function draw() {
        if (drawing) return;
        drawing = true;
        requestAnimationFrame(() => {
          drawing = false;
          if (!live || !streamed) return;
          renderMarkdown(streamed, bubbleText);
          transcript.scrollTop = transcript.scrollHeight;
        });
      }

      function onEvent(event) {
        if (!event || typeof event !== "object") return;
        if (event.type === "status" && typeof event.text === "string") {
          lastStatus = event.text;
          if (!streamed) bubbleText.textContent = lastStatus;
        } else if (event.type === "delta" && typeof event.text === "string") {
          streamed += event.text;
          draw();
        } else if (event.type === "reset") {
          streamed = "";
          bubbleText.textContent = lastStatus;
        } else if (event.type === "done" && typeof event.reply === "string") {
          live = false;
          finished = event;
        } else if (event.type === "error") {
          live = false;
          throw new Error(typeof event.error === "string" && event.error ? event.error : DEFAULT_ERROR);
        }
      }

      let buffer = "";
      function feed(chunk) {
        buffer += chunk;
        let cut;
        while ((cut = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          for (const line of block.split("\n")) {
            if (!line.startsWith("data: ")) continue; // keep-alive comments and anything else
            let event = null;
            try { event = JSON.parse(line.slice(6)); } catch (error) { /* skip a damaged line */ }
            onEvent(event);
          }
        }
      }

      try {
        if (response.body && response.body.getReader) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            feed(decoder.decode(value, { stream: true }));
          }
          feed(decoder.decode() + "\n\n");
        } else {
          feed((await response.text()) + "\n\n"); // a browser that cannot stream still gets the whole answer
        }
      } finally {
        live = false;
      }
      if (!finished) throw new Error("The reply was cut off. Please try again.");
      return finished;
    }

    async function sendMessage(text, files) {
      let userMessage;
      let typing;
      try {
        const attachments = await encodeFiles(files);
        userMessage = { role: "user", content: text, attachments };
        history.push(userMessage);

        addMessage("user", text || "Please review the attached file(s).", files);
        if (suggestionsElement) {
          suggestionsElement.remove();
          suggestionsElement = null;
        }
        typing = addMessage("assistant", "Thinking\u2026");
        const bubbleText = typing.querySelector(".bubble-text");
        const body = JSON.stringify({ messages: history.slice(-MAX_HISTORY_MESSAGES), summary });

        let data;
        try {
          data = await streamReply(body, bubbleText);
        } catch (error) {
          if (!(error && error.fallback)) throw error;
          data = await wholeReply(body, bubbleText);
        }

        history.push({ role: "assistant", content: data.reply, attachments: [] });
        // An API that folds inline still sends the notes with the reply. Keep the notes and only the newest messages.
        if (typeof data.summary === "string" && data.summary && Number.isInteger(data.keep_last) && data.keep_last > 0) {
          summary = data.summary;
          history = history.slice(-data.keep_last);
        }
        renderMarkdown(data.reply, typing.querySelector(".bubble-text"));
        transcript.scrollTop = transcript.scrollHeight;
        if (data.fold) startFold(data.fold.keep_last);
      } catch (error) {
        if (userMessage && history[history.length - 1] === userMessage) history.pop();
        if (typing) typing.remove();
        console.error("Sujeeth chat request failed:", error);
        addMessage("assistant", error && error.message
          ? error.message
          : "I couldn't reach the assistant. Check your connection and try again.");
      }
    }

    attachButton.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", () => {
      const incoming = Array.from(fileInput.files || []);
      let currentTotal = recentHistoryAttachmentBytes() + selectedFiles.reduce((sum, file) => sum + file.size, 0);

      for (const file of incoming) {
        const extension = (file.name.split(".").pop() || "").toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(extension)) {
          addMessage("assistant", file.name + " is not a supported file type.");
          continue;
        }
        if (selectedFiles.length >= MAX_FILES_PER_MESSAGE) {
          addMessage("assistant", "You can attach up to " + MAX_FILES_PER_MESSAGE + " files to one message.");
          break;
        }
        if (!file.size || file.size > MAX_FILE_BYTES) {
          addMessage("assistant", file.name + " must be no larger than 5 MB.");
          continue;
        }
        if (currentTotal + file.size > MAX_TOTAL_FILE_BYTES) {
          addMessage("assistant", "Attachments in the recent conversation must total no more than 7 MB. Start a new conversation to attach more.");
          break;
        }
        selectedFiles.push(file);
        currentTotal += file.size;
      }

      renderPending();
      fileInput.value = "";
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (busy) return;

      const text = input.value.trim();
      if (!text && !selectedFiles.length) return;

      const files = selectedFiles.slice();
      selectedFiles = [];
      renderPending();
      input.value = "";
      autosize();
      setBusy(true);
      try {
        await sendMessage(text, files);
      } finally {
        setBusy(false);
        input.focus();
      }
    });

    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });

    restartButton.addEventListener("click", () => {
      if (busy) return;
      history = [];
      summary = "";
      epoch += 1;
      selectedFiles = [];
      renderPending();
      renderGreeting();
      input.focus();
    });

    closeButton.addEventListener("click", closeChat);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeChat();
    });

    renderGreeting();
    warmApi();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();