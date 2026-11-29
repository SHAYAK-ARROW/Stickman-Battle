/**
 * MatchReview — Zero-Server-Load Time-Gap Momentum & Tactical Review Engine
 * Samples combat state every 0.5s of active play, computes 2s smoothed dy/dx
 * momentum slopes, and renders an interactive timeline graph inside the
 * post-match Victory / Defeat / Draw dialog.
 */
(function (global) {
    'use strict';

    const SAMPLE_INTERVAL = 0.5;
    const SMOOTH_WINDOW_SEC = 2.0;
    const MAX_SAMPLES = 720; // Up to 6 minutes @ 0.5s

    const state = {
        activeElapsedSec: 0,
        lastFrameAtMs: 0,
        nextSampleAt: 0,
        samples: [],
        codeTimeline: [], // [{ t, code }]
        latestCode: '',
        lastEditorLines: 0,
        quickMoveCount: 0,
        defenseMomentumBoost: 0,
        lastOppSpellSig: '',
        lastMySpellSig: '',
        pendingMyEvents: [],
        pendingOppEvents: [],
        selectedIdx: -1,
        defaultFocusIdx: 0,
        finalized: false,
        isBotMatch: true,
        isOpen: false,
        boundToggle: false,
        boundScrubber: false,
        boundCanvas: false,
        resizeBound: false
    };

    function countExecutableLines(codeStr) {
        if (!codeStr || typeof codeStr !== 'string') return 0;
        const lines = codeStr.split('\n');
        let count = 0;
        for (let i = 0; i < lines.length; i++) {
            const trimmed = lines[i].trim();
            if (trimmed.length > 0 && !trimmed.startsWith('#')) {
                count++;
            }
        }
        return count;
    }

    function setExpanded(open) {
        state.isOpen = !!open;
        const card = document.getElementById('match_review_card');
        const btn = document.getElementById('btn_toggle_match_review');
        const chev = document.getElementById('rev_toggle_chevron');
        if (card) card.style.display = state.isOpen ? 'flex' : 'none';
        if (btn) btn.setAttribute('aria-expanded', state.isOpen ? 'true' : 'false');
        if (chev) chev.innerText = state.isOpen ? '▴' : '▾';
    }

    function reset(initialCode) {
        state.activeElapsedSec = 0;
        state.lastFrameAtMs = 0;
        state.nextSampleAt = 0;
        state.samples = [];
        state.codeTimeline = [];
        state.latestCode = (typeof initialCode === 'string' && initialCode.trim()) ? initialCode.trim() : '';
        state.lastEditorLines = 0;
        state.quickMoveCount = 0;
        if (state.latestCode) {
            state.codeTimeline.push({ t: 0, code: state.latestCode });
        }
        state.defenseMomentumBoost = 0;
        state.lastOppSpellSig = '';
        state.lastMySpellSig = '';
        state.pendingMyEvents = [];
        state.pendingOppEvents = [];
        state.selectedIdx = -1;
        state.finalized = false;
        setExpanded(false);
        const section = document.getElementById('match_review_section');
        if (section) section.style.display = 'none';
    }

    function recordCodeRun(code, isQuickMove = false) {
        if (!code || typeof code !== 'string') return;
        const clean = code.trim();
        if (!clean) return;
        state.latestCode = clean;
        if (isQuickMove) {
            state.quickMoveCount++;
        } else {
            const execLines = countExecutableLines(clean);
            if (execLines > 0) {
                state.lastEditorLines = execLines;
            }
        }
        const t = Number(state.activeElapsedSec.toFixed(1));
        const last = state.codeTimeline[state.codeTimeline.length - 1];
        if (!last || last.code !== clean || Math.abs(last.t - t) >= 0.4) {
            state.codeTimeline.push({ t, code: clean });
        }
    }

    function getCodeLineSummary(fallbackCode) {
        if (state.lastEditorLines > 0) {
            const n = state.lastEditorLines;
            return {
                count: n,
                label: `${n} ${n === 1 ? 'line' : 'lines'}`,
                sharePhrase: `${n} ${n === 1 ? 'line' : 'lines'} of Python`
            };
        }
        if (state.quickMoveCount > 0) {
            return {
                count: 0,
                label: `Quick Moves (${state.quickMoveCount})`,
                sharePhrase: 'Quick Moves'
            };
        }
        const fallbackCount = countExecutableLines(fallbackCode || state.latestCode);
        const n = Math.max(1, fallbackCount);
        return {
            count: n,
            label: `${n} ${n === 1 ? 'line' : 'lines'}`,
            sharePhrase: `${n} ${n === 1 ? 'line' : 'lines'} of Python`
        };
    }

    function getCodeAtTime(t) {
        if (!state.codeTimeline.length) {
            return state.latestCode || '# Idle before first Run / Quick Move';
        }
        let chosen = '# Idle before first Run / Quick Move';
        for (let i = 0; i < state.codeTimeline.length; i++) {
            if (state.codeTimeline[i].t <= t + 0.05) {
                chosen = state.codeTimeline[i].code;
            } else {
                break;
            }
        }
        return chosen;
    }

    function describePlayerAction(p, spellsForSide, eventList) {
        const parts = [];
        if (eventList && eventList.length) {
            for (let i = 0; i < eventList.length; i++) {
                if (!parts.includes(eventList[i])) parts.push(eventList[i]);
            }
        }
        if (p) {
            if (p.has_dome) parts.push('cosec_dome()');
            else if (p.has_barrier) parts.push('sec_barrier()');
            else if (p.is_blocking) parts.push('block()');
            if (p.is_crouching) parts.push('crouch()');
            if (p.is_heavy) parts.push('heavy_attack()');
            else if (p.is_swing) parts.push('swing()');
            else if (p.attack_state && p.attack_state > 0) parts.push('attack()');
            if (p.has_sword === false) parts.push('throw_sword()');
        }
        if (spellsForSide && spellsForSide.length) {
            for (let i = 0; i < spellsForSide.length; i++) {
                const cmd = `${spellsForSide[i]}()`;
                if (!parts.includes(cmd)) parts.push(cmd);
            }
        }
        if (!parts.length) {
            return (p && p.actions_count > 0) ? 'move() / spacing' : 'idle / waiting';
        }
        return parts.slice(0, 3).join(' · ');
    }

    function getSpellSides(data, myPid) {
        const myDir = myPid === 1 ? 1 : -1;
        const mySpells = [];
        const oppSpells = [];
        const list = Array.isArray(data.spells) ? data.spells : [];
        for (let i = 0; i < list.length; i++) {
            const sp = list[i];
            if (!sp || !sp.type) continue;
            // Freshly spawned spell near t < 18 frames indicates recent cast
            if ((sp.t || 0) <= 22) {
                if ((sp.dir || 1) === myDir) mySpells.push(sp.type);
                else oppSpells.push(sp.type);
            }
        }
        return { mySpells, oppSpells };
    }

    function pushSample(data, myPid, tSec) {
        if (state.samples.length >= MAX_SAMPLES) return;
        const me = myPid === 2 ? data.player2 : data.player1;
        const opp = myPid === 2 ? data.player1 : data.player2;
        if (!me || !opp) return;

        const maxHp = Math.max(1, me.max_health || 10);
        const myHp = Math.max(0, Number(me.heart ?? maxHp));
        const oppHp = Math.max(0, Number(opp.heart ?? maxHp));
        const myEng = Math.max(0, Math.min(100, Math.round(Number(me.energy ?? 100))));
        const oppEng = Math.max(0, Math.min(100, Math.round(Number(opp.energy ?? 100))));

        let score;
        if (myHp <= 0 && oppHp > 0) {
            score = -100;
        } else if (oppHp <= 0 && myHp > 0) {
            score = 100;
        } else if (myHp <= 0 && oppHp <= 0) {
            score = 0;
        } else {
            const hpAdv = Math.max(-84, Math.min(84, (myHp - oppHp) * 14));
            const engAdv = ((myEng - oppEng) / 100) * 8;
            score = Math.max(-96, Math.min(96, Math.round((hpAdv + engAdv + state.defenseMomentumBoost) * 10) / 10));
        }

        // Gentle decay of transient shield/clash bonus
        state.defenseMomentumBoost *= 0.65;

        const { mySpells, oppSpells } = getSpellSides(data, myPid);
        const myMove = describePlayerAction(me, mySpells, state.pendingMyEvents);
        const oppMove = describePlayerAction(opp, oppSpells, state.pendingOppEvents);
        state.pendingMyEvents = [];
        state.pendingOppEvents = [];

        state.samples.push({
            t: Number(tSec.toFixed(1)),
            y: score,
            myHp,
            oppHp,
            maxHp,
            myEng,
            oppEng,
            myMove,
            oppMove,
            dydx: 0
        });
    }

    function recordFrame(data, myPid) {
        if (!data || !data.player1 || !data.player2 || state.finalized) return;

        const isGameOver = (data.player1.heart <= 0 || data.player2.heart <= 0);
        const gateEl = document.getElementById('battle_start_gate');
        const gateVisible = gateEl && gateEl.style.display !== 'none' && !global.gateDismissed;

        // Do not advance clock while waiting at Start Gate or paused
        if (!data.is_match_active || data.is_paused || gateVisible) {
            state.lastFrameAtMs = 0;
            return;
        }

        const nowMs = Date.now();
        if (state.lastFrameAtMs > 0) {
            const dt = Math.min(0.25, Math.max(0, (nowMs - state.lastFrameAtMs) / 1000));
            state.activeElapsedSec += dt;
        }
        state.lastFrameAtMs = nowMs;

        // Collect combat event badges for the current 0.5s bucket
        const oppPid = myPid === 2 ? 1 : 2;
        const events = Array.isArray(data.combat_events) ? data.combat_events : [];
        for (let i = 0; i < events.length; i++) {
            const ev = events[i];
            if (!ev || !ev.type) continue;
            if (ev.type === 'sword_clash') {
                state.pendingMyEvents.push('sword clash');
                state.pendingOppEvents.push('sword clash');
                state.defenseMomentumBoost = Math.min(10, state.defenseMomentumBoost + 3);
            } else if (ev.type === 'shield_block') {
                if (ev.defender === myPid) {
                    state.pendingMyEvents.push('blocked hit');
                    state.defenseMomentumBoost = Math.min(10, state.defenseMomentumBoost + 5);
                } else if (ev.defender === oppPid) {
                    state.pendingOppEvents.push('blocked hit');
                    state.defenseMomentumBoost = Math.max(-10, state.defenseMomentumBoost - 4);
                }
            } else if (ev.type === 'shield_break') {
                if (ev.defender === myPid) state.pendingMyEvents.push('guard broken');
                else state.pendingOppEvents.push('broke guard');
            } else if (ev.type === 'hit' || ev.type === 'spell_hit') {
                const dmg = ev.damage || 1;
                if (ev.defender === myPid) {
                    state.pendingOppEvents.push(`landed -${dmg} HP`);
                } else {
                    state.pendingMyEvents.push(`landed -${dmg} HP`);
                }
            }
        }

        if (state.samples.length === 0) {
            pushSample(data, myPid, 0);
            state.nextSampleAt = SAMPLE_INTERVAL;
        } else if (state.activeElapsedSec >= state.nextSampleAt) {
            pushSample(data, myPid, state.activeElapsedSec);
            state.nextSampleAt += SAMPLE_INTERVAL;
        }

        if (isGameOver && !state.finalized) {
            const lastT = state.samples.length ? state.samples[state.samples.length - 1].t : 0;
            const endT = Math.max(0.5, Number(state.activeElapsedSec.toFixed(1)));
            if (endT - lastT >= 0.2) {
                pushSample(data, myPid, endT);
            } else if (state.samples.length) {
                // Overwrite final bucket with exact KO HP/Energy
                state.samples.pop();
                pushSample(data, myPid, Math.max(lastT, endT));
            }
            finalizeSlopes();
            state.finalized = true;
        }
    }

    function finalizeSlopes() {
        const list = state.samples;
        if (!list.length) return;
        for (let i = 0; i < list.length; i++) {
            const cur = list[i];
            // Find lookback sample ~SMOOTH_WINDOW_SEC earlier (or earliest sample)
            let prev = list[0];
            for (let j = i - 1; j >= 0; j--) {
                prev = list[j];
                if ((cur.t - prev.t) >= SMOOTH_WINDOW_SEC - 0.05) break;
            }
            const dt = cur.t - prev.t;
            cur.dydx = dt > 0.05 ? Number(((cur.y - prev.y) / dt).toFixed(1)) : 0;
        }
    }

    function computeTurningPoints() {
        const list = state.samples;
        if (list.length < 2) return { bestIdx: -1, worstIdx: -1 };
        let bestIdx = -1;
        let bestVal = 3.5; // Ignore flat micro-noise
        let worstIdx = -1;
        let worstVal = -3.5;

        for (let i = 1; i < list.length; i++) {
            const slope = list[i].dydx;
            if (slope > bestVal) {
                bestVal = slope;
                bestIdx = i;
            }
            if (slope < worstVal) {
                worstVal = slope;
                worstIdx = i;
            }
        }
        return { bestIdx, worstIdx };
    }

    function chooseNiceTickStep(totalSec) {
        if (totalSec <= 12) return 2;
        if (totalSec <= 30) return 5;
        if (totalSec <= 70) return 10;
        if (totalSec <= 110) return 15;
        return 20;
    }

    function formatTimeLabel(sec) {
        const s = Math.max(0, sec);
        if (s < 60) {
            return Number.isInteger(s) ? `${s}s` : `${s.toFixed(1)}s`;
        }
        const m = Math.floor(s / 60);
        const rem = Math.round(s % 60);
        return `${m}:${rem < 10 ? '0' : ''}${rem}`;
    }

    function updateInspector(idx) {
        const list = state.samples;
        if (!list.length) return;
        const safeIdx = Math.max(0, Math.min(list.length - 1, idx));
        state.selectedIdx = safeIdx;
        const s = list[safeIdx];
        const isBotMatch = state.isBotMatch;

        const timeBadge = document.getElementById('rev_time_badge');
        const slopeBadge = document.getElementById('rev_slope_badge');
        const myStatsEl = document.getElementById('rev_my_vitals');
        const oppStatsEl = document.getElementById('rev_opp_vitals');
        const myCodeEl = document.getElementById('rev_my_code');
        const oppMoveEl = document.getElementById('rev_opp_move');
        const oppLabelEl = document.getElementById('rev_opp_label');
        const scrubber = document.getElementById('review_time_scrubber');

        if (timeBadge) timeBadge.innerText = `@ ${formatTimeLabel(s.t)}`;

        if (slopeBadge) {
            if (s.dydx >= 3.5) {
                slopeBadge.className = 'rev-slope-badge is-good';
                slopeBadge.innerText = `▲ Great Move (dy/dx +${s.dydx})`;
            } else if (s.dydx <= -3.5) {
                slopeBadge.className = 'rev-slope-badge is-bad';
                slopeBadge.innerText = `▼ Pressure / Hit (dy/dx ${s.dydx})`;
            } else if (s.y >= 12) {
                slopeBadge.className = 'rev-slope-badge is-ahead';
                slopeBadge.innerText = `Ahead (+${Math.round(s.y)})`;
            } else if (s.y <= -12) {
                slopeBadge.className = 'rev-slope-badge is-behind';
                slopeBadge.innerText = `Behind (${Math.round(s.y)})`;
            } else {
                slopeBadge.className = 'rev-slope-badge is-even';
                slopeBadge.innerText = `Even (${s.y >= 0 ? '+' : ''}${Math.round(s.y)})`;
            }
        }

        if (myStatsEl) myStatsEl.innerText = `❤️ ${s.myHp}/${s.maxHp} · ⚡ ${s.myEng}%`;
        if (oppStatsEl) oppStatsEl.innerText = `❤️ ${s.oppHp}/${s.maxHp} · ⚡ ${s.oppEng}%`;
        if (oppLabelEl) oppLabelEl.innerText = isBotMatch ? 'Bot Move' : 'Opponent Move';
        if (myCodeEl) myCodeEl.textContent = getCodeAtTime(s.t);
        if (oppMoveEl) oppMoveEl.textContent = s.oppMove || 'idle';
        if (scrubber) {
            scrubber.max = String(Math.max(0, list.length - 1));
            scrubber.value = String(safeIdx);
        }

        drawGraph();
    }

    function drawGraph() {
        const canvas = document.getElementById('match_review_canvas');
        const scroller = document.getElementById('rev_graph_scroller');
        if (!canvas || !scroller) return;

        const list = state.samples;
        if (list.length < 2) return;

        const containerW = Math.max(260, scroller.clientWidth || 460);
        const totalSec = Math.max(1, list[list.length - 1].t);
        const targetCssW = totalSec > 45
            ? Math.max(containerW, Math.min(2200, Math.round(totalSec * 10)))
            : containerW;
        const cssH = 158;
        const dpr = Math.min(2, global.devicePixelRatio || 1);

        canvas.style.width = `${targetCssW}px`;
        canvas.style.height = `${cssH}px`;
        canvas.width = Math.round(targetCssW * dpr);
        canvas.height = Math.round(cssH * dpr);

        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.scale(dpr, dpr);

        const padL = 34;
        const padR = 14;
        const padT = 14;
        const padB = 24;
        const plotW = Math.max(40, targetCssW - padL - padR);
        const plotH = Math.max(40, cssH - padT - padB);
        const midY = padT + plotH / 2;

        const xForTime = (t) => padL + (t / totalSec) * plotW;
        const yForScore = (y) => padT + ((100 - y) / 200) * plotH;

        ctx.clearRect(0, 0, targetCssW, cssH);

        // Background tint regions: Top = Player advantage, Bottom = Opponent advantage
        ctx.fillStyle = 'rgba(34, 197, 94, 0.05)';
        ctx.fillRect(padL, padT, plotW, plotH / 2);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.05)';
        ctx.fillRect(padL, midY, plotW, plotH / 2);

        // Horizontal baseline + bounds
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, midY);
        ctx.lineTo(padL + plotW, midY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Y-axis mini labels
        ctx.fillStyle = '#64748b';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText('YOU', padL - 5, padT + 8);
        ctx.fillText('0', padL - 5, midY);
        ctx.fillText('OPP', padL - 5, padT + plotH - 8);

        // Uniform X-axis ticks (equal steps, Start -> End)
        const step = chooseNiceTickStep(totalSec);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
        for (let tTick = 0; tTick <= totalSec; tTick += step) {
            const tx = xForTime(tTick);
            ctx.beginPath();
            ctx.moveTo(tx, padT);
            ctx.lineTo(tx, padT + plotH);
            ctx.stroke();
            ctx.fillStyle = '#94a3b8';
            ctx.fillText(formatTimeLabel(tTick), tx, padT + plotH + 6);
        }
        // End timestamp tick if not already near last grid label
        const lastGridTick = Math.floor(totalSec / step) * step;
        if ((totalSec - lastGridTick) >= step * 0.45) {
            ctx.fillStyle = '#cbd5e1';
            ctx.textAlign = 'right';
            ctx.fillText(formatTimeLabel(totalSec), padL + plotW, padT + plotH + 6);
        }

        // Fill subtle green above 0 / red below 0 along curve
        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, padT, plotW, plotH / 2);
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(xForTime(list[0].t), midY);
        for (let i = 0; i < list.length; i++) {
            ctx.lineTo(xForTime(list[i].t), yForScore(list[i].y));
        }
        ctx.lineTo(xForTime(list[list.length - 1].t), midY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, midY, plotW, plotH / 2);
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(xForTime(list[0].t), midY);
        for (let i = 0; i < list.length; i++) {
            ctx.lineTo(xForTime(list[i].t), yForScore(list[i].y));
        }
        ctx.lineTo(xForTime(list[list.length - 1].t), midY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
        ctx.fill();
        ctx.restore();

        // Draw segmented slope-aware line (green when climbing, red when dropping)
        ctx.lineWidth = 2.4;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        for (let i = 1; i < list.length; i++) {
            const p0 = list[i - 1];
            const p1 = list[i];
            const x0 = xForTime(p0.t), y0 = yForScore(p0.y);
            const x1 = xForTime(p1.t), y1 = yForScore(p1.y);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(x1, y1);
            if (p1.dydx >= 3.5) ctx.strokeStyle = '#4ade80';
            else if (p1.dydx <= -3.5) ctx.strokeStyle = '#f87171';
            else ctx.strokeStyle = '#38bdf8';
            ctx.stroke();
        }

        // Key turning point markers (Best Move & Steepest Drop)
        const { bestIdx, worstIdx } = computeTurningPoints();
        if (bestIdx >= 0) {
            const bx = xForTime(list[bestIdx].t);
            const by = yForScore(list[bestIdx].y);
            ctx.fillStyle = '#22c55e';
            ctx.beginPath();
            ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#052e16';
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }
        if (worstIdx >= 0) {
            const wx = xForTime(list[worstIdx].t);
            const wy = yForScore(list[worstIdx].y);
            ctx.fillStyle = '#ef4444';
            ctx.beginPath();
            ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#450a0a';
            ctx.lineWidth = 1.5;
            ctx.stroke();
        }

        // Selected scrubber vertical cursor + highlight dot
        if (state.selectedIdx >= 0 && state.selectedIdx < list.length) {
            const sel = list[state.selectedIdx];
            const sx = xForTime(sel.t);
            const sy = yForScore(sel.y);

            ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(sx, padT);
            ctx.lineTo(sx, padT + plotH);
            ctx.stroke();

            ctx.fillStyle = '#fbbf24';
            ctx.beginPath();
            ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        ctx.restore();
    }

    function bindInteractions() {
        const canvas = document.getElementById('match_review_canvas');
        const scrubber = document.getElementById('review_time_scrubber');
        const scroller = document.getElementById('rev_graph_scroller');

        const syncScrollToIdx = (idx) => {
            if (scroller && state.samples.length > 1) {
                const ratio = idx / (state.samples.length - 1);
                const maxScroll = scroller.scrollWidth - scroller.clientWidth;
                if (maxScroll > 0) scroller.scrollLeft = Math.round(maxScroll * ratio);
            }
        };

        const pickAtClientX = (clientX) => {
            if (!canvas || !state.samples.length) return;
            const rect = canvas.getBoundingClientRect();
            const padL = 34;
            const padR = 14;
            const plotW = Math.max(40, rect.width - padL - padR);
            const relX = Math.max(0, Math.min(plotW, clientX - rect.left - padL));
            const totalSec = Math.max(0.5, state.samples[state.samples.length - 1].t);
            const targetT = (relX / plotW) * totalSec;

            let bestIdx = 0;
            let bestDiff = Infinity;
            for (let i = 0; i < state.samples.length; i++) {
                const diff = Math.abs(state.samples[i].t - targetT);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIdx = i;
                }
            }
            updateInspector(bestIdx);
        };

        if (canvas && !state.boundCanvas) {
            state.boundCanvas = true;
            let dragging = false;
            canvas.addEventListener('pointerdown', (e) => {
                dragging = true;
                pickAtClientX(e.clientX);
            });
            canvas.addEventListener('pointermove', (e) => {
                if (dragging) pickAtClientX(e.clientX);
            });
            global.addEventListener('pointerup', () => { dragging = false; });
        }

        if (scrubber && !state.boundScrubber) {
            state.boundScrubber = true;
            scrubber.addEventListener('input', (e) => {
                const idx = parseInt(e.target.value, 10) || 0;
                updateInspector(idx);
                syncScrollToIdx(idx);
            });
        }

        if (!state.resizeBound) {
            state.resizeBound = true;
            global.addEventListener('resize', () => {
                const dialog = document.getElementById('victory_challenge_dialog');
                if (dialog && dialog.open && state.samples.length >= 2) {
                    drawGraph();
                }
            });
        }
    }

    function renderIntoDialog(isBotMatch) {
        const section = document.getElementById('match_review_section');
        const card = document.getElementById('match_review_card');
        const toggleBtn = document.getElementById('btn_toggle_match_review');
        const summarySpan = document.getElementById('rev_toggle_summary');
        if (!card) return;
        state.isBotMatch = !!isBotMatch;

        if (state.samples.length < 2) {
            if (section) section.style.display = 'none';
            card.style.display = 'none';
            return;
        }
        if (section) section.style.display = 'flex';

        const { bestIdx, worstIdx } = computeTurningPoints();
        if (summarySpan) {
            const hints = [];
            if (bestIdx >= 0) hints.push(`▲ ${formatTimeLabel(state.samples[bestIdx].t)}`);
            if (worstIdx >= 0) hints.push(`▼ ${formatTimeLabel(state.samples[worstIdx].t)}`);
            summarySpan.innerText = hints.length ? hints.join(' · ') : `${formatTimeLabel(state.samples[state.samples.length - 1].t)}`;
        }

        const jumpRow = document.getElementById('rev_turning_points');
        const scroller = document.getElementById('rev_graph_scroller');
        if (jumpRow) {
            jumpRow.innerHTML = '';
            const makeJumpBtn = (idx, label, cls) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `rev-jump-btn ${cls}`;
                btn.innerText = `${label} @ ${formatTimeLabel(state.samples[idx].t)}`;
                btn.addEventListener('click', () => {
                    updateInspector(idx);
                    if (scroller && state.samples.length > 1) {
                        const maxScroll = scroller.scrollWidth - scroller.clientWidth;
                        if (maxScroll > 0) scroller.scrollLeft = Math.round(maxScroll * (idx / (state.samples.length - 1)));
                    }
                });
                jumpRow.appendChild(btn);
            };
            if (bestIdx >= 0) makeJumpBtn(bestIdx, '▲ Best Move', 'is-good');
            if (worstIdx >= 0) makeJumpBtn(worstIdx, '▼ Hardest Hit', 'is-bad');
            if (bestIdx < 0 && worstIdx < 0) {
                const span = document.createElement('span');
                span.className = 'rev-even-note';
                span.innerText = 'Click anywhere on the timeline to inspect moves';
                jumpRow.appendChild(span);
            }
        }

        bindInteractions();

        state.defaultFocusIdx = worstIdx >= 0 ? worstIdx : (bestIdx >= 0 ? bestIdx : state.samples.length - 1);
        const scrubber = document.getElementById('review_time_scrubber');
        if (scrubber) {
            scrubber.max = String(Math.max(0, state.samples.length - 1));
            scrubber.value = String(Math.max(0, state.defaultFocusIdx));
        }

        if (toggleBtn && !state.boundToggle) {
            state.boundToggle = true;
            toggleBtn.addEventListener('click', () => {
                setExpanded(!state.isOpen);
                if (state.isOpen) {
                    const idxToShow = state.selectedIdx >= 0 ? state.selectedIdx : state.defaultFocusIdx;
                    updateInspector(idxToShow);
                    requestAnimationFrame(drawGraph);
                }
            });
        }

        // Default to collapsed so Victory/Defeat action buttons stay above the fold on mobile
        setExpanded(false);
    }

    global.MatchReview = {
        reset,
        recordCodeRun,
        getCodeLineSummary,
        recordFrame,
        renderIntoDialog
    };
})(window);
