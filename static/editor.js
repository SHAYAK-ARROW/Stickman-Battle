// ==============================================================================
// 📝 STICKMAN BATTLE - PYTHON CODE EDITOR & INTERACTIVE UI
// Handles: VS Code style line numbers, syntax error glow, indent guides,
// IDLE-style diagnostics, opponent dialogue prompt modal, command search.
// ==============================================================================

// --- PRIVATE IN-EDITOR DIAGNOSTICS (Opponent never sees this) ---
var codeMirrorInstance = null;
var activeErrorLine = null;

function isTouchDevice() {
    try {
        return Boolean(
            (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
            ('ontouchstart' in window && navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
        );
    } catch (e) {
        return false;
    }
}

function showMobileKeyboardBar(show) {
    let bar = document.getElementById('mobile_kb_bar');
    if (!show) {
        if (bar) bar.classList.remove('is-visible');
        return;
    }
    if (!isTouchDevice() && window.innerWidth > 900) return;
    if (!bar) {
        bar = document.createElement('div');
        bar.id = 'mobile_kb_bar';
        bar.className = 'mobile-kb-bar';
        bar.innerHTML = `
            <button type="button" class="kb-bar-btn kb-run-btn">▶ Run Code</button>
            <button type="button" class="kb-bar-btn kb-done-btn">⌨ Hide</button>
        `;
        document.body.appendChild(bar);
        bar.querySelector('.kb-run-btn').addEventListener('mousedown', (e) => e.preventDefault());
        bar.querySelector('.kb-run-btn').addEventListener('click', () => {
            if (typeof run === 'function') run();
            else {
                const runBtn = document.getElementById('run_btn');
                if (runBtn) runBtn.click();
            }
        });
        bar.querySelector('.kb-done-btn').addEventListener('mousedown', (e) => e.preventDefault());
        bar.querySelector('.kb-done-btn').addEventListener('click', () => {
            if (codeMirrorInstance) codeMirrorInstance.getInputField().blur();
            else if (document.activeElement && typeof document.activeElement.blur === 'function') {
                document.activeElement.blur();
            }
            showMobileKeyboardBar(false);
        });
    }
    if (window.visualViewport) {
        const bottomGap = Math.max(8, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop + 8);
        bar.style.bottom = `${bottomGap}px`;
    }
    bar.classList.add('is-visible');
}

if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
        const bar = document.getElementById('mobile_kb_bar');
        if (bar && bar.classList.contains('is-visible')) {
            const bottomGap = Math.max(8, window.innerHeight - window.visualViewport.height - window.visualViewport.offsetTop + 8);
            bar.style.bottom = `${bottomGap}px`;
        }
    });
}

function showDiagnostics(msg) {
    const diag = document.getElementById("editor_diagnostics");
    const diagMsg = document.getElementById("diag_message");
    if (!diag || !diagMsg) return;
    diagMsg.innerText = msg;
    diag.style.display = "flex";

    // Highlight the failing line in CodeMirror or legacy gutter
    const match = msg.match(/line\s+(\d+)/i);
    if (match) {
        const lineNum = parseInt(match[1], 10);
        if (codeMirrorInstance) {
            if (activeErrorLine !== null) {
                codeMirrorInstance.removeLineClass(activeErrorLine, "background", "cm-error-line");
            }
            activeErrorLine = lineNum - 1;
            codeMirrorInstance.addLineClass(activeErrorLine, "background", "cm-error-line");
            codeMirrorInstance.scrollIntoView({ line: activeErrorLine, ch: 0 }, 50);
        } else {
            updateLineNumbers(lineNum);
        }
    }
}

function dismissDiagnostics() {
    const diag = document.getElementById("editor_diagnostics");
    if (diag) diag.style.display = "none";
    if (codeMirrorInstance && activeErrorLine !== null) {
        codeMirrorInstance.removeLineClass(activeErrorLine, "background", "cm-error-line");
        activeErrorLine = null;
    } else {
        updateLineNumbers();
    }
}


// --- VS Code Style Code Editor (Line Numbers, Dynamic Indent Guides & Auto-Indent) ---
var ide = document.getElementById("ide");
var lineNumbers = document.getElementById("line_numbers");
var indentGuides = document.getElementById("indent_guides");

function updateLineNumbers(highlightLine = null) {
    if (!ide || !lineNumbers) return;
    const lines = ide.value.split("\n");
    let numbers = "";
    for (let i = 1; i <= lines.length; i++) {
        if (highlightLine && i === highlightLine) {
            numbers += `<span class="line-error-highlight">${i}</span><br>`;
        } else {
            numbers += i + "<br>";
        }
    }
    lineNumbers.innerHTML = numbers;
}

function updateIndentGuides() {
    if (!ide || !indentGuides) return;
    const lines = ide.value.split("\n");
    const indents = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().length === 0) {
            indents.push(-1);
        } else {
            let leadingSpaces = 0;
            for (let c = 0; c < line.length; c++) {
                if (line[c] === ' ') leadingSpaces += 1;
                else if (line[c] === '\t') leadingSpaces += 4;
                else break;
            }
            indents.push(Math.floor(leadingSpaces / 4));
        }
    }
    
    for (let i = 0; i < indents.length; i++) {
        if (indents[i] === -1) {
            let prevIndent = 0;
            for (let p = i - 1; p >= 0; p--) {
                if (indents[p] !== -1) { prevIndent = indents[p]; break; }
            }
            let nextIndent = 0;
            for (let n = i + 1; n < indents.length; n++) {
                if (indents[n] !== -1) { nextIndent = indents[n]; break; }
            }
            indents[i] = Math.min(prevIndent, nextIndent);
        }
    }
    
    let html = "";
    for (let i = 0; i < lines.length; i++) {
        const lvl = indents[i];
        if (lvl > 0) {
            let spans = "";
            for (let j = 0; j < lvl; j++) {
                spans += '<span style="display:inline-block; width:4ch; height:20px; box-sizing:border-box; border-right:1px solid rgba(255, 255, 255, 0.15); vertical-align:top;"></span>';
            }
            html += `<div style="height:20px; line-height:20px; white-space:pre;">${spans}</div>`;
        } else {
            html += '<div style="height:20px; line-height:20px; white-space:pre;"></div>';
        }
    }
    indentGuides.innerHTML = html;
}

function syncEditorScroll() {
    if (!ide) return;
    if (lineNumbers) lineNumbers.scrollTop = ide.scrollTop;
    if (indentGuides) {
        indentGuides.scrollTop = ide.scrollTop;
        indentGuides.scrollLeft = ide.scrollLeft;
    }
}

function updateEditorUI() {
    updateLineNumbers();
    updateIndentGuides();
}

// --- Stickman Battle Game Autocomplete Dictionary (VS Code Style Hints) ---
const BATTLE_HINTS = [
    // Core combat commands
    { text: "attack()", displayText: "🗡️ attack() · Fast sword strike" },
    { text: "heavy_attack()", displayText: "💥 heavy_attack() · Break shields (slow)" },
    { text: "swing()", displayText: "⚔️ swing() · Swift horizontal slash" },
    { text: "block()", displayText: "🛡️ block() · Raise shield defense" },
    { text: "dodge()", displayText: "💨 dodge() · Quick backward retreat" },
    { text: "dash(3)", displayText: "⚡ dash(step) · Fast forward charge" },
    { text: "jump(15)", displayText: "🦘 jump(power) · Leap into air" },
    { text: "flip()", displayText: "🔄 flip() · Face opposite direction" },
    { text: "crouch(30)", displayText: "🦆 crouch(duration) · Duck under high strikes" },
    { text: "move(2)", displayText: "🏃 move(step) · Walk forward" },
    { text: "wait(1)", displayText: "⏳ wait(seconds) · Rest and recharge energy" },
    { text: "throw_sword()", displayText: "🗡️ throw_sword() · Ranged sword projectile" },

    // Trigonometric spells
    { text: "math.sin(45)", displayText: "🌊 math.sin(power) · Sine wave projectile" },
    { text: "math.cos(45)", displayText: "🌀 math.cos(power) · Cosine wave pulse" },
    { text: "math.tan(45)", displayText: "⚡ math.tan(power) · Ground spike eruption" },
    { text: "math.sec(45)", displayText: "🛡️ math.sec(power) · Kinetic barrier aura" },
    { text: "math.cosec(45)", displayText: "🔮 math.cosec(power) · Defensive dome" },
    { text: "math.cot(45)", displayText: "🧱 math.cot(power) · Shockwave wall" },

    // Tactical sensory telemetry
    { text: "get_enemy_distance()", displayText: "📏 get_enemy_distance() · Distance to opponent" },
    { text: "is_enemy_attacking()", displayText: "⚠️ is_enemy_attacking() · Opponent swinging?" },
    { text: "is_enemy_blocking()", displayText: "🛡️ is_enemy_blocking() · Opponent shielded?" },
    { text: "is_enemy_crouching()", displayText: "🦆 is_enemy_crouching() · Opponent ducking?" },
    { text: "is_enemy_airborne()", displayText: "🦘 is_enemy_airborne() · Opponent in air?" },
    { text: "get_enemy_direction()", displayText: "🧭 get_enemy_direction() · Opponent facing direction" },
    { text: "get_my_health()", displayText: "❤️ get_my_health() · Your remaining hearts" },
    { text: "get_enemy_health()", displayText: "💔 get_enemy_health() · Opponent remaining hearts" },
    { text: "get_my_energy()", displayText: "⚡ get_my_energy() · Your current stamina" },
    { text: "get_enemy_energy()", displayText: "🔋 get_enemy_energy() · Opponent stamina" },
    { text: "print()", displayText: "💬 print(msg) · Display speech bubble" },

    // Python basic syntax
    { text: "if ", displayText: "🔀 if condition:" },
    { text: "elif ", displayText: "🔀 elif condition:" },
    { text: "else:\n    ", displayText: "🔀 else:" },
    { text: "for i in range(5):\n    ", displayText: "🔁 for loop" },
    { text: "while ", displayText: "🔁 while loop (bounded)" },
    { text: "import math\n", displayText: "📐 import math" }
];

function initCodeMirror() {
    if (typeof CodeMirror !== "undefined" && ide) {
        const frame = document.querySelector(".editor-frame");
        if (frame) frame.classList.add("has-codemirror");

        // Register custom Python + Game Battle autocomplete provider
        CodeMirror.registerHelper("hint", "python", function(cm) {
            const cur = cm.getCursor();
            const token = cm.getTokenAt(cur);
            const line = cur.line;
            const lineText = cm.getLine(line);

            // Don't show combat command hints inside comments, strings, or when defining a function name (def ...)
            if (token.type === "comment" || token.type === "string" || token.type === "def") {
                return null;
            }

            // Also suppress suggestions if the user is typing a function name after 'def '
            const textBeforeCursor = lineText.slice(0, cur.ch);
            if (/^\s*def\s+\w*$/.test(textBeforeCursor)) {
                return null;
            }

            let start = token.start;
            let end = cur.ch;
            let word = token.string.toLowerCase().replace(/^[^\w\.]+/, "");

            // If cursor is right after dot (e.g. 'math.'), resolve parent module
            if (token.string === "." || word === ".") {
                const prevToken = cm.getTokenAt(CodeMirror.Pos(line, token.start));
                if (prevToken && prevToken.string) {
                    word = (prevToken.string.trim() + ".").toLowerCase();
                    start = prevToken.start;
                }
            }

            if (!word) return null;

            // Smart scoring & prefix filtering:
            // 1. Direct prefix (e.g. 'g' -> 'get_enemy_distance()') -> score 1
            // 2. Word boundary prefix after '_' or '.' (e.g. 'dist' -> 'get_enemy_distance()', 'cos' -> 'math.cos()') -> score 2
            // 3. For multi-letter words (>= 3 chars), allow clean token substring match (score 3)
            // Never match single letters loosely inside unrelated words (e.g. 'g' inside 'swing' or 'range')!
            const scoredMatches = [];

            for (const h of BATTLE_HINTS) {
                const clean = h.text.toLowerCase().replace(/\(.*$/, "").trim();
                const parts = clean.split(/[_\.]/);

                let score = -1;

                if (clean.startsWith(word)) {
                    score = 1;
                } else if (parts.some(p => p.startsWith(word))) {
                    score = 2;
                } else if (word.length >= 3 && clean.includes(word)) {
                    score = 3;
                }

                if (score !== -1) {
                    scoredMatches.push({ item: h, score: score });
                }
            }

            if (scoredMatches.length === 0) return null;

            // Direct prefix matches come first, followed by subword matches
            scoredMatches.sort((a, b) => a.score - b.score);

            return {
                list: scoredMatches.map(m => {
                    const item = Object.assign({}, m.item);
                    item.render = function(element, self, data) {
                        const raw = data.displayText || data.text;
                        const parts = raw.split(" · ");
                        const left = parts[0] || data.text;
                        const right = parts[1] || "";

                        const cmdSpan = document.createElement("span");
                        cmdSpan.className = "hint-cmd";
                        cmdSpan.textContent = left;
                        element.appendChild(cmdSpan);

                        if (right) {
                            const descSpan = document.createElement("span");
                            descSpan.className = "hint-desc";
                            descSpan.textContent = " · " + right;
                            element.appendChild(descSpan);
                        }
                    };

                    // Smart insertion handler: prevents double brackets & positions cursor accurately
                    item.hint = function(cm, data, completion) {
                        const cur = cm.getCursor();
                        const lineText = cm.getLine(cur.line) || "";
                        const after = lineText.slice(cur.ch);
                        const insertText = completion.text;

                        // Clean up existing trailing duplicate brackets
                        let toCh = cur.ch;
                        if (insertText.endsWith("()")) {
                            if (after.startsWith("()")) {
                                toCh += 2;
                            } else if (after.startsWith(")")) {
                                toCh += 1;
                            }
                        } else if (insertText.includes("(") && after.startsWith(")")) {
                            toCh += 1;
                        }

                        const fromPos = CodeMirror.Pos(cur.line, start);
                        const toPos = CodeMirror.Pos(cur.line, toCh);

                        cm.replaceRange(insertText, fromPos, toPos, "complete");

                        // Smart cursor placement:
                        if (insertText.includes("(") && insertText.endsWith(")")) {
                            const openIdx = insertText.indexOf("(");
                            const closeIdx = insertText.lastIndexOf(")");
                            if (closeIdx > openIdx + 1) {
                                // Has default param like dash(3) -> select param for effortless overwriting
                                cm.setSelection(
                                    CodeMirror.Pos(cur.line, start + openIdx + 1),
                                    CodeMirror.Pos(cur.line, start + closeIdx)
                                );
                            } else {
                                // Empty parens like attack() -> place cursor at end
                                cm.setCursor(CodeMirror.Pos(cur.line, start + insertText.length));
                            }
                        } else {
                            cm.setCursor(CodeMirror.Pos(cur.line, start + insertText.length));
                        }
                    };

                    return item;
                }),
                from: CodeMirror.Pos(line, start),
                to: CodeMirror.Pos(line, end)
            };
        });

        codeMirrorInstance = CodeMirror.fromTextArea(ide, {
            mode: { name: "python", version: 3, singleLineStringErrors: false },
            theme: "dracula",
            lineNumbers: true,
            indentUnit: 4,
            tabSize: 4,
            indentWithTabs: false,
            lineWrapping: true,
            autofocus: false,
            viewportMargin: Infinity,
            extraKeys: {
                "Ctrl-Space": function(cm) {
                    cm.showHint({
                        hint: CodeMirror.hint.python,
                        completeSingle: false,
                        closeCharacters: /[\s,;:>)]/,
                        closeOnUnfocus: true
                    });
                },
                "Ctrl-Enter": function(cm) {
                    if (typeof run === 'function') {
                        run();
                    } else {
                        const runBtn = document.getElementById('run_btn');
                        if (runBtn) runBtn.click();
                    }
                },
                "Cmd-Enter": function(cm) {
                    if (typeof run === 'function') {
                        run();
                    } else {
                        const runBtn = document.getElementById('run_btn');
                        if (runBtn) runBtn.click();
                    }
                },
                "Ctrl-S": function(cm) {
                    if (typeof saveCurrentStrategy === 'function') {
                        saveCurrentStrategy();
                    }
                },
                "Cmd-S": function(cm) {
                    if (typeof saveCurrentStrategy === 'function') {
                        saveCurrentStrategy();
                    }
                },
                "Esc": function(cm) {
                    if (cm.state.completionActive) {
                        cm.state.completionActive.close();
                    }
                }
            }
        });

        window.codeMirrorInstance = codeMirrorInstance;
        window.editor = codeMirrorInstance;

        // Auto-unlock AudioContext and show mobile floating Run/Hide bar when focused
        codeMirrorInstance.on("focus", function() {
            if (window.AudioEngine && window.AudioEngine.handleFirstUserGesture) {
                window.AudioEngine.handleFirstUserGesture();
            }
            showMobileKeyboardBar(true);
        });
        codeMirrorInstance.on("blur", function() {
            setTimeout(() => {
                const active = document.activeElement;
                if (!active || !active.closest('.mobile-kb-bar')) {
                    showMobileKeyboardBar(false);
                }
            }, 120);
        });
        codeMirrorInstance.on("mousedown", function() {
            if (window.AudioEngine && window.AudioEngine.handleFirstUserGesture) {
                window.AudioEngine.handleFirstUserGesture();
            }
        });

        // Auto-show suggestions on typing letters or dot (skip automatic popup on touch keyboards)
        codeMirrorInstance.on("inputRead", function(cm, change) {
            if (isTouchDevice()) return;
            if (change.origin !== "+input") return;
            const ch = change.text[0];
            // Responsive auto-complete on typing identifiers or dot
            if (ch === "." || /[a-zA-Z_]/.test(ch)) {
                cm.showHint({
                    hint: CodeMirror.hint.python,
                    completeSingle: false,
                    closeCharacters: /[\s,;:>)]/,
                    closeOnUnfocus: true
                });
            }
        });

        codeMirrorInstance.on("change", function() {
            // Sync textarea for live RUN CODE without overwriting saved Strategy Vault slots
            codeMirrorInstance.save();
        });

        // Live Character Counter & Limit Indicator
        function updateCharCounter() {
            const counter = document.getElementById("char_counter");
            if (!counter || !codeMirrorInstance) return;
            const len = codeMirrorInstance.getValue().length;
            counter.innerText = `${len}/2000`;
            if (len > 2000) {
                counter.style.color = "#ef4444";
                counter.style.fontWeight = "bold";
                counter.title = `Code exceeds maximum limit by ${len - 2000} characters!`;
            } else if (len > 1800) {
                counter.style.color = "#f59e0b";
                counter.style.fontWeight = "normal";
                counter.title = `${2000 - len} characters remaining`;
            } else {
                counter.style.color = "var(--text-secondary)";
                counter.style.fontWeight = "normal";
                counter.title = `${2000 - len} characters remaining`;
            }
        }
        codeMirrorInstance.on("change", updateCharCounter);
        updateCharCounter();

        // Initialize 10-slot Strategy Vault with active slot
        initStrategyVault();

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(function() {
                if (codeMirrorInstance) codeMirrorInstance.refresh();
            });
        }
        window.addEventListener("resize", function() {
            if (codeMirrorInstance) codeMirrorInstance.refresh();
        });
        setTimeout(function() {
            if (codeMirrorInstance) codeMirrorInstance.refresh();
        }, 50);
        setTimeout(function() {
            if (codeMirrorInstance) codeMirrorInstance.refresh();
        }, 150);
        setTimeout(function() {
            if (codeMirrorInstance) codeMirrorInstance.refresh();
        }, 350);
    } else if (ide) {
        // Fallback for standalone/legacy mode without CodeMirror
        ide.addEventListener("input", updateEditorUI);
        ide.addEventListener("scroll", syncEditorScroll);

        ide.addEventListener("keydown", function(e) {
            const start = this.selectionStart;
            const end = this.selectionEnd;

            if (e.key === "Tab") {
                e.preventDefault();
                this.value = this.value.substring(0, start) + "    " + this.value.substring(end);
                this.selectionStart = this.selectionEnd = start + 4;
                updateEditorUI();
            } else if (e.key === "Enter") {
                e.preventDefault();
                const textBefore = this.value.substring(0, start);
                const textAfter = this.value.substring(end);
                const currentLine = textBefore.split("\n").pop();
                const match = currentLine.match(/^\s*/);
                let indent = match ? match[0] : "";

                if (currentLine.trim().endsWith(":")) {
                    indent += "    ";
                }

                this.value = textBefore + "\n" + indent + textAfter;
                this.selectionStart = this.selectionEnd = start + 1 + indent.length;
                updateEditorUI();
                this.dispatchEvent(new Event("scroll"));
            } else if (e.key === "Backspace" && start === end && start >= 4) {
                const before = this.value.substring(start - 4, start);
                const currentLineBefore = this.value.substring(0, start).split("\n").pop();
                if (before === "    " && /^\s+$/.test(currentLineBefore)) {
                    e.preventDefault();
                    this.value = this.value.substring(0, start - 4) + this.value.substring(start);
                    this.selectionStart = this.selectionEnd = start - 4;
                    updateEditorUI();
                }
            }
        });

        updateEditorUI();
    }
}

// Initialize CodeMirror on page load
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCodeMirror);
} else {
    initCodeMirror();
}

// ==============================================================================
// 📁 STRATEGY VAULT - 10 SLOTS CLEAN ARCHITECTURE (100% USER-CREATED LOADOUTS)
// ==============================================================================
function getStrategyVault() {
    try {
        const raw = localStorage.getItem('stickman_strategy_vault_v2');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length === 10) return parsed;
        }
    } catch (e) {
        console.warn("Strategy Vault parse failed:", e);
    }

    // 10 Blank Custom Strategy Slots for Player-Crafted Tactics
    const slots = [];
    for (let i = 1; i <= 10; i++) {
        slots.push({
            id: i,
            title: `[Empty Slot]`,
            code: `# Slot ${i}: [Empty Slot]\n# Write your Python battle logic here and click '💾 Save Strategy' (Ctrl+S)!\n`,
            updated: null
        });
    }
    saveStrategyVault(slots);
    return slots;
}

function saveStrategyVault(slots) {
    try {
        localStorage.setItem('stickman_strategy_vault_v2', JSON.stringify(slots));
    } catch (e) {
        console.warn("Strategy Vault save failed:", e);
    }
}

function getActiveSlotId() {
    const val = parseInt(localStorage.getItem('stickman_active_strategy_slot') || "1", 10);
    return isNaN(val) || val < 1 || val > 10 ? 1 : val;
}

function setActiveSlotId(slotId) {
    localStorage.setItem('stickman_active_strategy_slot', slotId.toString());
}

function initStrategyVault() {
    const select = document.getElementById('strategy_slot_select');
    if (!select) return;

    const slots = getStrategyVault();
    const activeSlotId = getActiveSlotId();

    select.innerHTML = "";
    slots.forEach(s => {
        const opt = document.createElement("option");
        opt.value = s.id;
        const displayTitle = (s.title && s.title !== `[Empty Slot]`) ? s.title : `[Empty Slot]`;
        opt.textContent = `Slot ${s.id}: ${displayTitle}`;
        select.appendChild(opt);
    });

    select.value = activeSlotId;
    const current = slots.find(s => s.id === activeSlotId) || slots[0];

    // Populate active slot's saved code into editor if editor empty or default
    if (codeMirrorInstance && current.code && (!codeMirrorInstance.getValue() || codeMirrorInstance.getValue().startsWith("# Slot"))) {
        codeMirrorInstance.setValue(current.code);
        codeMirrorInstance.save();
    }
}

function onStrategySlotChange(slotId) {
    const id = parseInt(slotId, 10);
    setActiveSlotId(id);
    const slots = getStrategyVault();
    const slot = slots.find(s => s.id === id);
    if (!slot) return;

    // Instant live load into editor on slot change
    if (codeMirrorInstance) {
        codeMirrorInstance.setValue(slot.code || `# Slot ${id}: [Empty Slot]\n`);
        codeMirrorInstance.save();
        if (!isTouchDevice()) codeMirrorInstance.focus();

        const wrapper = codeMirrorInstance.getWrapperElement();
        if (wrapper) {
            wrapper.classList.remove("cm-insert-pulse");
            void wrapper.offsetWidth;
            wrapper.classList.add("cm-insert-pulse");
            setTimeout(() => wrapper.classList.remove("cm-insert-pulse"), 1000);
        }
    } else if (ide) {
        ide.value = slot.code || "";
        if (!isTouchDevice()) ide.focus();
    }

    if (typeof showToast === 'function') {
        const displayTitle = (slot.title && slot.title !== "[Empty Slot]") ? slot.title : `[Empty Slot]`;
        showToast({
            title: "Strategy Loaded",
            message: `Loaded Slot ${id}: "${displayTitle}"`,
            type: "info",
            duration: 1800
        });
    }
}

function openSaveStrategyDialog() {
    const activeId = getActiveSlotId();
    const slots = getStrategyVault();
    const slot = slots.find(s => s.id === activeId);
    if (!slot) return;

    const slotNumEl = document.getElementById('save_modal_slot_num');
    if (slotNumEl) slotNumEl.textContent = activeId.toString();

    const input = document.getElementById('save_modal_input');
    const currentClean = (slot.title && slot.title !== "[Empty Slot]") ? slot.title : "";
    if (input) {
        input.value = currentClean || `Custom Tactic ${activeId}`;
    }

    const dialog = document.getElementById('save_strategy_dialog');
    if (dialog && typeof dialog.showModal === 'function') {
        dialog.showModal();
        if (input) {
            setTimeout(() => {
                input.focus();
                input.select();
            }, 60);
        }
    }
}

function closeSaveStrategyDialog() {
    const dialog = document.getElementById('save_strategy_dialog');
    if (dialog && typeof dialog.close === 'function') {
        dialog.close();
    }
}

function confirmSaveStrategy() {
    const activeId = getActiveSlotId();
    const slots = getStrategyVault();
    const slot = slots.find(s => s.id === activeId);
    if (!slot) return;

    const input = document.getElementById('save_modal_input');
    let newTitle = input ? input.value.trim() : "";
    if (!newTitle) {
        newTitle = `Custom Tactic ${activeId}`;
    }

    slot.title = newTitle;
    if (codeMirrorInstance) {
        slot.code = codeMirrorInstance.getValue();
    } else if (ide) {
        slot.code = ide.value;
    }
    slot.updated = Date.now();

    saveStrategyVault(slots);

    if (typeof window.trackGameEvent === 'function') {
        window.trackGameEvent('strategy_vault_saved', {
            slot_id: activeId,
            title: newTitle
        });
    }

    // Update select dropdown option label
    const select = document.getElementById('strategy_slot_select');
    if (select) {
        const opt = select.querySelector(`option[value="${activeId}"]`);
        if (opt) {
            opt.textContent = `Slot ${activeId}: ${newTitle}`;
        }
    }

    closeSaveStrategyDialog();

    if (typeof showToast === 'function') {
        showToast({
            title: "Strategy Saved! 💾",
            message: `Saved to Slot ${activeId}: "${newTitle}"`,
            type: "success",
            duration: 2500
        });
    }
}

function saveCurrentStrategy() {
    openSaveStrategyDialog();
}

function insertCurrentStrategy(explicitSlotId = null) {
    const select = document.getElementById('strategy_slot_select');
    let slotId = null;

    if (explicitSlotId !== null && typeof explicitSlotId !== 'undefined' && !isNaN(explicitSlotId)) {
        slotId = parseInt(explicitSlotId, 10);
    } else if (select) {
        slotId = parseInt(select.value, 10);
    } else {
        slotId = getActiveSlotId();
    }

    setActiveSlotId(slotId);
    const slots = getStrategyVault();
    const slot = slots.find(s => s.id === slotId);
    if (!slot) return;

    const titleInput = document.getElementById('strategy_title_input');
    if (titleInput) {
        titleInput.value = slot.title.replace(/^Slot \d+:\s*/, "");
    }
    if (select) {
        select.value = slotId.toString();
    }

    if (codeMirrorInstance) {
        codeMirrorInstance.setValue(slot.code);
        codeMirrorInstance.save();
        if (!isTouchDevice()) codeMirrorInstance.focus();

        // Trigger visible pulse glow animation on editor
        const wrapper = codeMirrorInstance.getWrapperElement();
        if (wrapper) {
            wrapper.classList.remove("cm-insert-pulse");
            void wrapper.offsetWidth; // trigger reflow
            wrapper.classList.add("cm-insert-pulse");
            setTimeout(() => wrapper.classList.remove("cm-insert-pulse"), 1200);
        }
    } else if (ide) {
        ide.value = slot.code;
        if (!isTouchDevice()) ide.focus();
    }

    closeStrategyVaultDialog();

    if (typeof showToast === 'function') {
        showToast({
            title: "Strategy Loaded!",
            message: `Slot ${slotId}: "${slot.title}" inserted into battle!`,
            type: "success",
            duration: 2200
        });
    }
}

function openStrategyVaultDialog() {
    renderVaultCards();
    const dialog = document.getElementById('strategy_vault_dialog');
    if (dialog && typeof dialog.showModal === 'function') {
        dialog.showModal();
    }
}

function closeStrategyVaultDialog() {
    const dialog = document.getElementById('strategy_vault_dialog');
    if (dialog && typeof dialog.close === 'function') {
        dialog.close();
    }
}

function renderVaultCards() {
    const grid = document.getElementById('vault_cards_grid');
    if (!grid) return;

    const slots = getStrategyVault();
    const activeId = getActiveSlotId();

    grid.innerHTML = "";
    slots.forEach(s => {
        const isActive = s.id === activeId;
        const card = document.createElement("div");
        card.className = "vault-card" + (isActive ? " active-slot" : "");

        const previewSnippet = (s.code || "")
            .split("\n")
            .filter(line => line.trim().length > 0 && !line.trim().startsWith("#"))
            .slice(0, 3)
            .join("\n") || "# Empty Strategy Slot";

        card.innerHTML = `
            <div class="vault-card-header">
                <span class="vault-card-badge">Slot ${s.id}</span>
                <span class="vault-card-title" title="${escapeStrategyHtml(s.title)}">${escapeStrategyHtml(s.title)}</span>
            </div>
            <div class="vault-card-preview">${escapeStrategyHtml(previewSnippet)}</div>
            <div class="vault-card-actions">
                <button type="button" class="vault-card-btn vault-card-btn-insert" onclick="insertCurrentStrategy(${s.id})">
                    ⚡ Insert into Battle
                </button>
                <button type="button" class="vault-card-btn vault-card-btn-save" onclick="saveToVaultCard(${s.id})" title="Save current editor code to this slot">
                    💾 Save Here
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

function saveToVaultCard(slotId) {
    setActiveSlotId(slotId);
    saveCurrentStrategy();
    renderVaultCards();
}

function escapeStrategyHtml(str) {
    if (!str) return "";
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// Global exposure
window.saveCurrentStrategy = saveCurrentStrategy;
window.openSaveStrategyDialog = openSaveStrategyDialog;
window.closeSaveStrategyDialog = closeSaveStrategyDialog;
window.confirmSaveStrategy = confirmSaveStrategy;
window.insertCurrentStrategy = insertCurrentStrategy;
window.onStrategySlotChange = onStrategySlotChange;
window.initStrategyVault = initStrategyVault;
window.openStrategyVaultDialog = openStrategyVaultDialog;
window.closeStrategyVaultDialog = closeStrategyVaultDialog;
window.saveToVaultCard = saveToVaultCard;

// --- OPPONENT INPUT MODAL (Model 1 Challenge/Dialogue) ---
const appSocket = (typeof socket !== 'undefined' ? socket : (typeof window !== 'undefined' ? window.socket : null));
if (appSocket) {
    appSocket.on('prompt_opponent_input', function(data) {
        if (data.from_player !== MY_PLAYER_ID) {
            let modal = document.getElementById('opponent_input_modal');
            let title = document.getElementById('input_modal_title');
            let prompt = document.getElementById('input_modal_prompt');
            let field = document.getElementById('input_modal_field');
            if (modal && prompt && field) {
                title.innerText = `💬 Player ${data.from_player} asks:`;
                prompt.innerText = data.prompt || "Say something:";
                field.value = "";
                modal.style.display = "block";
                setTimeout(() => field.focus(), 50);
            }
        }
    });
}

function sendInputReply() {
    let modal = document.getElementById('opponent_input_modal');
    let field = document.getElementById('input_modal_field');
    if (!field || !modal) return;
    let reply = field.value.trim();
    if (reply) {
        const curSocket = (typeof socket !== 'undefined' ? socket : (typeof window !== 'undefined' ? window.socket : null));
        if (curSocket) {
            curSocket.emit('reply_input', {
                room_id: typeof ROOM_ID !== 'undefined' ? ROOM_ID : 'default',
                from_player: MY_PLAYER_ID,
                reply: reply
            });
        }
    }
    modal.style.display = "none";
    field.value = "";
}

document.addEventListener('DOMContentLoaded', () => {
    setupCommandsTableInsertButtons();
    document.getElementById('input_modal_send')?.addEventListener('click', sendInputReply);
    document.getElementById('input_modal_close')?.addEventListener('click', () => {
        let modal = document.getElementById('opponent_input_modal');
        if (modal) modal.style.display = "none";
    });
    document.getElementById('input_modal_field')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            sendInputReply();
        }
    });
});


// --- Commands Dialog Live Search Filter ---
function filterCommands(query) {
    const table = document.getElementById("commands_table");
    if (!table) return;
    const q = query.toLowerCase().trim();
    const rows = table.querySelectorAll("tr");
    rows.forEach((row, idx) => {
        if (idx === 0) return; // Skip table header
        const text = row.innerText.toLowerCase();
        row.style.display = (!q || text.includes(q)) ? "" : "none";
    });
}


// Quick banter chip helper for dialogue
function sendQuickReply(text) {
    const field = document.getElementById('input_modal_field');
    if (field) field.value = text;
    sendInputReply();
}


// --- Quick Code Snippet Insertion (Quick Chips & Commands Manual Insert) ---
function insertSnippet(snippet) {
    if (codeMirrorInstance) {
        const doc = codeMirrorInstance.getDoc();
        const cursor = doc.getCursor();
        let toInsert = snippet;
        const currentLine = doc.getLine(cursor.line) || "";
        const needsNewlineBefore = currentLine.trim().length > 0;
        if (needsNewlineBefore) {
            toInsert = "\n" + toInsert;
        }
        doc.replaceRange(toInsert + "\n", cursor);

        // Move cursor cleanly to the end of the inserted snippet
        const targetLine = cursor.line + (needsNewlineBefore ? 1 : 0);
        doc.setCursor({ line: targetLine, ch: snippet.length });

        if (!isTouchDevice()) codeMirrorInstance.focus();
        codeMirrorInstance.save();
        return;
    }

    const editor = document.getElementById("ide");
    if (!editor) return;
    
    const start = editor.selectionStart !== undefined ? editor.selectionStart : editor.value.length;
    const end = editor.selectionEnd !== undefined ? editor.selectionEnd : editor.value.length;
    const text = editor.value;
    
    let toInsert = snippet;
    // If not at beginning and preceding character isn't a newline, start on a new line
    if (start > 0 && text[start - 1] !== '\n') {
        toInsert = '\n' + toInsert;
    }
    // If not at end and succeeding character isn't a newline, end with a newline
    if (end < text.length && text[end] !== '\n') {
        toInsert = toInsert + '\n';
    }
    
    editor.value = text.substring(0, start) + toInsert + text.substring(end);
    const newPos = start + toInsert.length;
    editor.selectionStart = editor.selectionEnd = newPos;
    if (!isTouchDevice()) editor.focus();
    
    if (typeof updateLineNumbers === 'function') updateLineNumbers();
    if (typeof updateIndentGuides === 'function') updateIndentGuides();
}

window.insertSnippet = insertSnippet;

// --- ⚡ 1-Click Action Snippet Runner (Zero-Friction Duel) ---
const QUICK_MOVE_SNIPPETS = new Set([
    "run(3)",
    "dash(3)",
    "attack()",
    "heavy_attack()",
    "block()",
    "sin_wave()",
]);

function isDefaultOrQuickMoveCode(codeStr) {
    const trimmed = (codeStr || "").trim();
    if (!trimmed) return true;
    const nonComment = trimmed
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("#"))
        .join("\n");
    if (!nonComment) return true;
    if (QUICK_MOVE_SNIPPETS.has(nonComment)) return true;
    // Built-in starter script shipped in <textarea id="ide">
    if (nonComment === "if get_enemy_distance() > 100:\ndash(3)\nelse:\nattack()") return true;
    return false;
}

function syncSnippetToEditorLazy(snippet) {
    if (!snippet) return;
    setTimeout(() => {
        if (codeMirrorInstance) {
            const currentVal = codeMirrorInstance.getValue();
            if (!isDefaultOrQuickMoveCode(currentVal)) {
                if (typeof logCombatTelemetry === 'function') {
                    logCombatTelemetry('code', '[QUICK MOVE]', `${snippet} queued · custom script kept safe`);
                }
                return;
            }
            if (currentVal !== snippet) {
                codeMirrorInstance.setValue(snippet);
                codeMirrorInstance.save();
            }
            if (!isTouchDevice()) {
                const wrapper = codeMirrorInstance.getWrapperElement();
                if (wrapper) {
                    wrapper.classList.remove("cm-insert-pulse");
                    void wrapper.offsetWidth;
                    wrapper.classList.add("cm-insert-pulse");
                    setTimeout(() => wrapper.classList.remove("cm-insert-pulse"), 800);
                }
            }
        } else {
            const editor = document.getElementById("ide");
            if (editor && !isDefaultOrQuickMoveCode(editor.value)) {
                return;
            }
            if (editor && editor.value !== snippet) {
                editor.value = snippet;
            }
            if (typeof updateLineNumbers === 'function') updateLineNumbers();
            if (typeof updateIndentGuides === 'function') updateIndentGuides();
        }
    }, 0);
}
window.syncSnippetToEditorLazy = syncSnippetToEditorLazy;

function runSnippet(snippet) {
    if (window.AudioEngine) window.AudioEngine.playClick();

    // Send network action immediately before non-blocking CodeMirror display sync
    if (typeof run === 'function') {
        run(snippet);
    }
    syncSnippetToEditorLazy(snippet);
}

window.runSnippet = runSnippet;

// --- ⚡ Tactical Action Dock Runner & Cooldown Manager ---
window.triggerTacticalAction = function(btnId, snippet, cooldownMs) {
    const btn = document.getElementById(btnId);
    if (!btn) {
        if (typeof runSnippet === 'function') runSnippet(snippet);
        return;
    }

    if (btn.classList.contains('is-on-cooldown') || btn.classList.contains('is-low-energy')) {
        // Visual buzz feedback if player attempts action while on cooldown or low energy
        btn.classList.remove('pill-buzz-denied');
        void btn.offsetWidth;
        btn.classList.add('pill-buzz-denied');
        setTimeout(() => btn.classList.remove('pill-buzz-denied'), 280);
        if (btn.classList.contains('is-low-energy') && typeof logCombatTelemetry === 'function') {
            const need = btn.getAttribute('data-need-energy') || 'energy';
            logCombatTelemetry('warn', '[ENERGY]', `Need ${need} for ${snippet}`);
        }
        return;
    }

    // Execute snippet in editor and arena
    if (typeof runSnippet === 'function') {
        runSnippet(snippet);
    }

    // Start 360° circular cooldown radial sweep
    btn.classList.add('is-on-cooldown');
    const duration = cooldownMs || 500;
    const startTime = performance.now();

    function updateCooldown(now) {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        const remainingPct = Math.max(0, (1 - progress) * 100);
        btn.style.setProperty('--cooldown-pct', `${remainingPct.toFixed(1)}%`);

        if (elapsed < duration) {
            requestAnimationFrame(updateCooldown);
        } else {
            btn.classList.remove('is-on-cooldown');
            btn.style.removeProperty('--cooldown-pct');
            btn.classList.remove('is-ready-flash');
            void btn.offsetWidth;
            btn.classList.add('is-ready-flash');
            setTimeout(() => btn.classList.remove('is-ready-flash'), 450);
        }
    }
    requestAnimationFrame(updateCooldown);
};

function setupCommandsTableInsertButtons() {
    const table = document.getElementById("commands_table");
    if (!table) return;
    
    const headerRow = table.querySelector("thead tr");
    if (headerRow && !headerRow.querySelector(".insert-col-header")) {
        const th = document.createElement("th");
        th.className = "insert-col-header";
        th.style.width = "75px";
        th.style.textAlign = "center";
        th.innerText = "Action";
        headerRow.appendChild(th);
    }
    
    const rows = table.querySelectorAll("tbody tr");
    rows.forEach(tr => {
        if (tr.querySelector(".insert-cmd-btn")) return;
        let codeSnippet = "";
        if (tr.cells[3]) {
            codeSnippet = tr.cells[3].innerText.trim();
        } else if (tr.cells[1]) {
            codeSnippet = tr.cells[1].innerText.trim();
        }
        
        const td = document.createElement("td");
        td.style.textAlign = "center";
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "insert-cmd-btn";
        btn.innerText = "➕ Insert";
        btn.title = `Insert "${codeSnippet}" into editor`;
        btn.onclick = (e) => {
            e.stopPropagation();
            insertSnippet(codeSnippet);
            if (typeof showToast === 'function') {
                showToast({
                    title: "Snippet Inserted!",
                    message: `Added "${codeSnippet}" to your combat code.`,
                    type: "success",
                    duration: 1800
                });
            }
        };
        td.appendChild(btn);
        tr.appendChild(td);
    });
}

// ==============================================================================
// ↔️ COCKPIT LAYOUT SPLITTER & EDITOR WIDTH CONTROLLER (HORIZONTAL RESIZER)
// ==============================================================================
const COCKPIT_LAYOUT_PRESETS = [
    { name: '30%', term: '20fr', arena: '50fr', editor: '30fr' },
    { name: '42%', term: '18fr', arena: '40fr', editor: '42fr' },
    { name: '22%', term: '18fr', arena: '60fr', editor: '22fr' }
];
let currentCockpitPresetIdx = 0;

function applyCockpitLayout(term, arena, editor, label) {
    const layout = document.getElementById('battle_layout');
    const presetBtn = document.getElementById('layout_preset_label');
    if (!layout) return;
    layout.style.setProperty('--col-term', term);
    layout.style.setProperty('--col-arena', arena);
    layout.style.setProperty('--col-editor', editor);
    if (presetBtn && label) presetBtn.textContent = `Width: ${label}`;
    try {
        localStorage.setItem('sb_layout_ratio', JSON.stringify({ term, arena, editor, label }));
    } catch(e) {}
    const cm = window.codeMirrorInstance || window.editor;
    if (cm && typeof cm.refresh === 'function') {
        setTimeout(() => cm.refresh(), 40);
    }
}

window.toggleEditorLayoutPreset = function() {
    currentCockpitPresetIdx = (currentCockpitPresetIdx + 1) % COCKPIT_LAYOUT_PRESETS.length;
    const p = COCKPIT_LAYOUT_PRESETS[currentCockpitPresetIdx];
    applyCockpitLayout(p.term, p.arena, p.editor, p.name);
    if (typeof showToast === 'function') {
        showToast({
            title: "Layout Adjusted",
            message: `Editor width set to ${p.name}.`,
            type: "info",
            duration: 1500
        });
    }
};

(function initCockpitLayoutSplitter() {
    function setupSplitter() {
        const layout = document.getElementById('battle_layout');
        const splitter = document.getElementById('layout_splitter');
        if (!layout || !splitter) return;

        // Load saved layout preference
        try {
            const saved = JSON.parse(localStorage.getItem('sb_layout_ratio'));
            if (saved && saved.term && saved.arena && saved.editor) {
                applyCockpitLayout(saved.term, saved.arena, saved.editor, saved.label || '30%');
                const matchedIdx = COCKPIT_LAYOUT_PRESETS.findIndex(p => p.editor === saved.editor);
                if (matchedIdx !== -1) currentCockpitPresetIdx = matchedIdx;
            }
        } catch(e) {}

        // Drag to resize between Arena and Editor
        let isDragging = false;
        let startX = 0;
        let startArenaW = 0;
        let startEditorW = 0;
        let availableW = 0;

        splitter.addEventListener('mousedown', (e) => {
            if (window.innerWidth <= 960) return;
            isDragging = true;
            splitter.classList.add('is-dragging');
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
            startX = e.clientX;

            const arena = document.getElementById('battle_stage');
            const editorEl = document.getElementById('code_eddior');
            startArenaW = arena ? arena.getBoundingClientRect().width : 0;
            startEditorW = editorEl ? editorEl.getBoundingClientRect().width : 0;
            availableW = startArenaW + startEditorW;
            e.preventDefault();
        });

        window.addEventListener('mousemove', (e) => {
            if (!isDragging) return;
            const deltaX = e.clientX - startX;
            let newArenaW = startArenaW + deltaX;
            let newEditorW = startEditorW - deltaX;

            // Bounds: Arena min 440px, Editor min 320px
            if (newArenaW < 440) {
                newArenaW = 440;
                newEditorW = availableW - 440;
            } else if (newEditorW < 320) {
                newEditorW = 320;
                newArenaW = availableW - 320;
            }

            const arenaFr = (newArenaW / availableW * 80).toFixed(1) + 'fr';
            const editorFr = (newEditorW / availableW * 80).toFixed(1) + 'fr';
            const approxPct = Math.round(newEditorW / (availableW + 300) * 100);
            applyCockpitLayout('20fr', arenaFr, editorFr, `${approxPct}%`);
        });

        window.addEventListener('mouseup', () => {
            if (!isDragging) return;
            isDragging = false;
            splitter.classList.remove('is-dragging');
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            const cm = window.codeMirrorInstance || window.editor;
            if (cm && typeof cm.refresh === 'function') {
                cm.refresh();
            }
        });

        // Double click resets to standard 30%
        splitter.addEventListener('dblclick', () => {
            currentCockpitPresetIdx = 0;
            const p = COCKPIT_LAYOUT_PRESETS[0];
            applyCockpitLayout(p.term, p.arena, p.editor, p.name);
            if (typeof showToast === 'function') {
                showToast({
                    title: "Layout Reset",
                    message: "Reset to default 20% : 50% : 30% layout.",
                    type: "info",
                    duration: 1500
                });
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupSplitter);
    } else {
        setupSplitter();
    }
})();
