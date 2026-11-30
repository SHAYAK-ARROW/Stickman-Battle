"""
SACE Battle Bot Server Adapter
=============================
Integrates the MasterBotBrain with the live Flask-SocketIO game engine (game.py).
Provides human-friendly pacing (1.0s - 1.4s interval), LocalStorage memory hydration,
and real-time tactical action execution.

Author: Shayak Sadhukhan & Gemini
Version: 2.0.0
"""

import time
import random
import json
import logging
from typing import Optional, Dict, Any

from .sace_engine import MasterBotBrain, load_localstorage_grant, perceive_distance

logger = logging.getLogger("stickman_battle.sace")


def _spell_power_arg(param: int) -> int:
    """Normalize SACE 1-90 spell power for Character._queue_power_spell."""
    return max(1, min(90, param)) if param > 0 else 45


def _is_shield_broken(character) -> bool:
    shield = getattr(character, "shield", None)
    return bool(shield is not None and getattr(shield, "broken_timer", 0) > 0)


def _needs_flip(bot_char, player_char, deadband: float = 12.0) -> bool:
    """Returns True when bot is clearly facing away from the player beyond close overlap deadband."""
    px = getattr(player_char, "x", None)
    bx = getattr(bot_char, "x", None)
    bdir = getattr(bot_char, "direction", 1)
    if px is None or bx is None:
        return False
    return (px > bx + deadband and bdir == -1) or (px < bx - deadband and bdir == 1)


def _ensure_facing_player(bot_char, player_char) -> bool:
    """Queues an immediate 0-energy flip when the bot faces away from the player."""
    if _needs_flip(bot_char, player_char):
        execute_action(bot_char, "flip", 0)
        return True
    return False


def _trigger_shield_block(character) -> bool:
    """Raise shield immediately only if shield is intact and character can pay 10 energy."""
    shield = getattr(character, "shield", None)
    if shield is None:
        character.block()
        return True
    if getattr(shield, "broken_timer", 0) > 0:
        return False
    if shield.block_timer > 0:
        return True
    cur_energy = getattr(character, "energy", 100)
    if cur_energy < 10:
        return False
    character.energy = cur_energy - 10
    return bool(shield.block())


def execute_action(character, action_name: str, param: int = 0):
    """Executes a parsed combat action on a character entity."""
    clean = str(action_name).lower().strip()
    try:
        p = int(round(float(param)))
    except (ValueError, TypeError):
        p = 0

    if clean == "move":
        character.move(max(1, p) if p != 0 else 1)
    elif clean == "run":
        if hasattr(character, "run"):
            character.run(max(1, p) if p != 0 else 3)
        elif hasattr(character, "run_to"):
            character.run_to(max(1, p) if p != 0 else 3)
    elif clean == "dash":
        character.dash(max(1, p) if p != 0 else 2)
    elif clean == "dodge":
        character.dodge(max(1, p) if p != 0 else 2)
    elif clean == "jump":
        # SACE Master Bot stays grounded: jumping into projectile arcs is tactically fatal
        return
    elif clean == "crouch":
        if getattr(character, "crouch_timer", 0) > 0:
            return
        if hasattr(character, "action_queue") and any(a[0] == "crouch" for a in character.action_queue):
            return
        character.crouch()
    elif clean == "swing":
        character.swing()
    elif clean == "attack":
        character.attack()
    elif clean == "heavy_attack":
        character.heavy_attack()
    elif clean == "block":
        _trigger_shield_block(character)
    elif clean == "flip":
        if hasattr(character, "flip"):
            character.flip()
    elif clean == "sin_wave":
        character.sin_wave(_spell_power_arg(p))
    elif clean == "cos_wave":
        character.cos_wave(_spell_power_arg(p))
    elif clean == "tan_spike":
        character.tan_spike(_spell_power_arg(p))
    elif clean == "sec_barrier":
        character.sec_barrier(_spell_power_arg(p))
    elif clean == "cosec_dome":
        character.cosec_dome(_spell_power_arg(p))


class SaceBattleBot:
    """Production server-side adapter for the SACE Master Bot AI."""

    def __init__(self, difficulty: float = 1.0, avatar_level: str = "3"):
        self.difficulty = "master"
        self.avatar_level = str(avatar_level)
        titles = {
            "1": "👑 SACE Master Bot (Avatar 1: Apprentice)",
            "2": "👑 SACE Master Bot (Avatar 2: Tactical)",
            "3": "👑 SACE Master Bot (Avatar 3: Grandmaster)"
        }
        self.title = titles.get(self.avatar_level, titles["3"])
        self.mistake_rate = 0.15 if self.avatar_level == "1" else (0.08 if self.avatar_level == "2" else 0.04)
        self.brain = MasterBotBrain(difficulty=difficulty)

        # Pacing intervals calibrated per avatar level:
        # Avatar 3 (Master / SACE): 0.35s - 0.50s (competitive tournament AI reflexes)
        # Avatar 2 (Tactical): 0.60s - 0.85s (swift cadence)
        # Avatar 1 (Apprentice): 1.80s - 2.50s (forgiving, beginner-friendly)
        if self.avatar_level == "1":
            self.interval_range = (1.80, 2.50)
        elif self.avatar_level == "2":
            self.interval_range = (0.60, 0.85)
        else:
            self.interval_range = (0.35, 0.50)
        self.decision_interval = random.uniform(*self.interval_range)
        self.last_decision_time = time.time()
        self.last_banter_time = time.time()
        self.last_crouch_time = 0.0
        self.last_evasion_time = 0.0
        self.last_melee_reflex_time = 0.0
        self.evaded_spell_ids = set()
        self.last_known_health = 10
        self.last_player_health = 10
        self.consecutive_hits_taken = 0
        self.last_hit_time = 0.0
        self.last_player_aggro_time = time.time() + 1.0
        self.is_enraged = False

        self.player_last_action = None
        self.last_tracked_action_id = None
        self.last_combat_action = None
        self.player_attack_start_at = 0.0

        self.banter_phrases = [
            "Analyzing your Python loops... 🧠",
            "Fascinating algorithm! Adapting strategy...",
            "Tactical pattern observed: Shifting counter-guard!",
            "My 5-gram weights are evolving in real-time! ⚡",
            "Trig calculus engaged: Wave trajectory predicted! 📐",
            "Shield angle computed: Counter-strike ready! 🛡️",
            "SACE Neural Model active: All functions decoded! 🧠",
            "Can your next function break my prediction?",
            "Optimizing counter-trajectory... 📐",
            "Sharpen your loops, coder! ⚔️"
        ]

    def reset(self):
        """Resets timers and in-round telemetry for a fresh round."""
        self.last_decision_time = time.time()
        self.last_banter_time = time.time()
        self.last_crouch_time = 0.0
        self.last_evasion_time = 0.0
        self.last_melee_reflex_time = 0.0
        self.evaded_spell_ids.clear()
        self.last_known_health = 10
        self.last_player_health = 10
        self.consecutive_hits_taken = 0
        self.last_hit_time = 0.0
        self.last_player_aggro_time = time.time() + 1.0
        self.is_enraged = False
        self.last_combat_action = None
        self.player_attack_start_at = 0.0
        if self.avatar_level == "1":
            self.interval_range = (1.80, 2.50)
        elif self.avatar_level == "2":
            self.interval_range = (0.60, 0.85)
        else:
            self.interval_range = (0.35, 0.50)
        self.decision_interval = random.uniform(*self.interval_range)
        self.player_last_action = None

    def _record_bot_decision(
        self, dist_cat: str, action_name: str, param: int = 0, context_tag: Optional[str] = None
    ) -> None:
        """Tracks recent bot action so live combat outcomes attribute mid-match rewards."""
        self.last_combat_action = (dist_cat, action_name, param, context_tag, time.time())

    def _tier3_rollout_kwargs(
        self,
        bot_char,
        player_char,
        active_spells,
        pred_action: Optional[str] = None,
        context_tag: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Collects strictly observable arena physics state for Tier 3 O(1) rollout."""
        p_sword = getattr(player_char, "sword", None)
        p_shield = getattr(player_char, "shield", None)
        return {
            "bot_x": float(getattr(bot_char, "x", 600.0)),
            "player_x": float(getattr(player_char, "x", 200.0)),
            "bot_energy": float(getattr(bot_char, "energy", 100.0)),
            "shield_broken": _is_shield_broken(bot_char),
            "player_sword_state": int(getattr(p_sword, "attack_state", 0)) if p_sword else 0,
            "player_sword_is_heavy": bool(getattr(p_sword, "is_heavy", False)) if p_sword else False,
            "player_cast_timer": int(getattr(player_char, "cast_timer", 0)),
            "player_blocking": bool(p_shield and getattr(p_shield, "block_timer", 0) > 0),
            "player_crouching": getattr(player_char, "crouch_timer", 0) > 0,
            "player_has_sword": bool(getattr(player_char, "has_sword", True)),
            "active_spells": active_spells,
            "pred_action": pred_action,
            "context_tag": context_tag,
        }

    def _attribute_live_combat_feedback(self, room, bot_char, player_char, now: float) -> None:
        """Feeds real-time exchange results (hits, blocks, breaks, evades, fusions) into brain._reward_table."""
        cur_p_hp = getattr(player_char, "heart", 10)
        cur_b_hp = getattr(bot_char, "heart", 10)
        if cur_p_hp > self.last_player_health:
            self.last_player_health = cur_p_hp

        recent = self.last_combat_action
        events = getattr(getattr(room, "engine", None), "combat_events", None) or []

        if recent and (now - recent[4] <= 1.5):
            r_dist, r_act, r_param, r_ctx, _ = recent
            delta = 0
            for ev in events:
                etype = ev.get("type")
                if etype == "shield_break" and ev.get("defender") == 2:
                    delta -= 4
                elif etype == "damage_hit":
                    if ev.get("target") == 2:
                        delta -= 2 * int(ev.get("damage", 1))
                    elif ev.get("target") == 1:
                        delta += 2 * int(ev.get("damage", 1))
                elif etype in ("shield_block", "evasion", "barrier_absorb") and ev.get("defender") == 2:
                    delta += 2
                elif etype in ("trig_fusion", "wave_clash", "spell_slice"):
                    delta += 2

            # Fallback HP-delta signal for rooms without combat_events
            if delta == 0:
                if cur_p_hp < self.last_player_health:
                    delta += 2
                if cur_b_hp < self.last_known_health:
                    delta -= 2

            if delta != 0:
                self.brain.record_exchange_feedback(
                    r_dist, r_act, r_param, reward_delta=max(-6, min(6, delta)), context_tag=r_ctx
                )
                # Attribute each exchange at most once unless damage keeps landing
                if delta > 0:
                    self.last_combat_action = None

        self.last_player_health = cur_p_hp

    def load_grant(self, raw_grant_data: Any) -> bool:
        """Hydrates the brain memory with weights from browser localStorage or socket dict."""
        if not raw_grant_data:
            return False
        try:
            if isinstance(raw_grant_data, dict):
                raw_json = json.dumps(raw_grant_data)
            else:
                raw_json = str(raw_grant_data)
            grant = load_localstorage_grant(raw_json)
            if grant and not grant.is_empty:
                self.brain._apply_grant(grant)
                logger.info(f"SACE Master Bot successfully hydrated memory from player grant: {len(self.brain.weights)} keys loaded.")
                return True
        except Exception as e:
            logger.warning(f"Failed to load SACE grant: {e}. Falling back to default seed weights.")
        return False

    def export_grant(self) -> Dict[str, Any]:
        """Exports learned weights as a lightweight dictionary for localStorage persistence."""
        try:
            return self.brain.export_to_dict()
        except Exception as e:
            logger.error(f"Error exporting SACE grant: {e}")
            return {}

    def tick(self, room):
        """Called every frame (60 FPS) by the server tick loop."""
        if getattr(room, "is_paused", False):
            # When paused, keep decision and aggro timestamps refreshed so unpause stays fair
            now_p = time.time()
            self.last_decision_time = now_p
            self.last_player_aggro_time = now_p
            return

        bot_char = room.player2
        player_char = room.player1

        if room.player1.heart <= 0 or room.player2.heart <= 0:
            return

        now = time.time()
        real_dist = abs(player_char.x - bot_char.x)
        dist_cat = perceive_distance(real_dist, noise_rate=0.03 if self.avatar_level == "3" else 0.07)

        # 0. PHASE 2 ENRAGE TRIGGER (Avatar 3 Grandmaster enters Hyper-Overclock when HP <= 4)
        if self.avatar_level == "3" and bot_char.heart <= 4 and not getattr(self, "is_enraged", False):
            self.is_enraged = True
            self.interval_range = (0.20, 0.35)
            self.decision_interval = random.uniform(*self.interval_range)
            bot_char.speech_text = "🔥 PHASE 2: HYPER-OVERCLOCK ACTIVATED!"
            bot_char.speech_timer = 90
            logger.info("👑 SACE Master Bot entered PHASE 2 ENRAGE MODE (HP <= 4)!")

        # 1. CONTINUOUS 60 FPS REAL-TIME PERCEPTION
        # Track player actions every single frame so repetitive loops are never missed!
        detected_player_act = None
        if hasattr(player_char, "sword") and player_char.sword.attack_state != 0:
            is_heavy = getattr(player_char.sword, "is_heavy", False)
            detected_player_act = ("heavy_attack" if is_heavy else "attack", 0)
        elif getattr(player_char, "crouch_timer", 0) > 0:
            detected_player_act = ("crouch", 0)
        elif hasattr(player_char, "shield") and player_char.shield.block_timer > 0:
            detected_player_act = ("block", 0)
        elif getattr(player_char, "cast_timer", 0) > 0:
            last_cast = getattr(player_char, "last_spell_cast", "sin_wave")
            detected_player_act = (last_cast, 0)
        elif player_char.x != getattr(player_char, "target_x", player_char.x):
            detected_player_act = ("dash", 2)
        # Note: Do NOT peek into player_char.action_queue! Bot perceives only observable physical arena actions.

        # Learn immediately when player executes any new action (reset tracker on idle so repeated same-move spam is captured!)
        if detected_player_act and detected_player_act != self.player_last_action:
            prior = list(self.brain.action_history)
            self.brain.record_player_action(detected_player_act[0], detected_player_act[1])
            self.brain.update_learning(dist_cat, detected_player_act[0], detected_player_act[1], prior)
            self.player_last_action = detected_player_act
            if detected_player_act[0] in ("attack", "heavy_attack", "swing", "throw_sword", "sin_wave", "cos_wave", "tan_spike", "dash"):
                self.last_player_aggro_time = now
        elif detected_player_act is None:
            self.player_last_action = None

        # 1.5 REAL-TIME COMBAT OUTCOME ATTRIBUTION & INSTANT FACING
        self._attribute_live_combat_feedback(room, bot_char, player_char, now)
        if (
            _needs_flip(bot_char, player_char)
            and abs(bot_char.x - getattr(bot_char, "target_x", bot_char.x)) <= 40
            and (not hasattr(bot_char, "sword") or bot_char.sword.attack_state == 0)
            and (not hasattr(bot_char, "shield") or bot_char.shield.block_timer == 0)
            and getattr(bot_char, "cast_timer", 0) == 0
        ):
            bot_char.direction = 1 if player_char.x > bot_char.x else -1

        # 2. COMBO BREAKER (Disrupts repetitive button-mashing attack loops)
        current_health = bot_char.heart
        if current_health < self.last_known_health:
            dmg_taken = self.last_known_health - current_health
            self.last_known_health = current_health
            if now - self.last_hit_time < 2.0:
                self.consecutive_hits_taken += dmg_taken
            else:
                self.consecutive_hits_taken = dmg_taken
            self.last_hit_time = now

            # If bot took 2 or more consecutive hits within 2.0s in close quarters:
            # Avatar 1 (Apprentice): combo breaker only triggers after 4+ hits (much more forgiving)
            combo_threshold = 4 if self.avatar_level == "1" else (3 if self.avatar_level == "2" else 2)
            if self.consecutive_hits_taken >= combo_threshold and real_dist < 125:
                self.consecutive_hits_taken = 0
                if hasattr(bot_char, "action_queue"):
                    bot_char.action_queue.clear()
                if _needs_flip(bot_char, player_char):
                    bot_char.direction = 1 if player_char.x > bot_char.x else -1
                # Frame-1 immediate parry barrier with shield (respects 10-energy block cost)
                _trigger_shield_block(bot_char)
                # Tactical disengage: slide back out of immediate sword reach away from opponent
                disengage_dir = 1 if bot_char.x >= player_char.x else -1
                bot_char.target_x = max(60, min(740, bot_char.target_x + (45 * disengage_dir)))
                bot_char.speed_x = 6
                self.last_melee_reflex_time = now
                self.last_decision_time = now
                if hasattr(bot_char, "say") and random.random() < 0.65:
                    bot_char.say(random.choice(["Combo broken! 🛡️", "Predictable loop! ⚔️", "Guard reset! ⚡"]))
                logger.info(f"SACE Master Bot activated COMBO BREAKER at dist {real_dist:.1f}px!")
                return
        elif current_health > self.last_known_health:
            # Rematch or health reset
            self.last_known_health = current_health
            self.consecutive_hits_taken = 0

        # 3. EMERGENCY TACTICAL REFLEX (Shuts down mindless attack spam!)
        active_spells = getattr(room.engine, "spells", [])
        recent_hist = self.brain.action_history[-2:]
        is_spam_loop = (len(recent_hist) == 2 and recent_hist[0] == recent_hist[1])
        base_reflex = 0.96 if self.avatar_level == "3" else (0.50 if self.avatar_level == "2" else 0.15)
        reflex_rate = 0.99 if (is_spam_loop and self.avatar_level == "3") else (0.85 if (is_spam_loop and self.avatar_level == "2") else base_reflex)
        reflex_cd = 0.14 if self.avatar_level == "3" else 0.35
        is_player_attacking_near = (
            real_dist < 110
            and hasattr(player_char, "sword")
            and player_char.sword.attack_state != 0
        )
        if is_player_attacking_near:
            if self.player_attack_start_at == 0.0:
                self.player_attack_start_at = now
        else:
            self.player_attack_start_at = 0.0

        # Tier 3 fair 50ms (~3-frame) windup floor on live attack_state==1 to avoid psychic ping-illusion
        windup_ready = (
            self.avatar_level != "3"
            or getattr(player_char.sword, "attack_state", 0) != 1
            or (now - self.player_attack_start_at) >= 0.05
        ) if is_player_attacking_near else False

        if is_player_attacking_near and windup_ready and (now - self.last_melee_reflex_time > reflex_cd):
            bot_sword_busy = hasattr(bot_char, "sword") and bot_char.sword.attack_state != 0
            bot_shield_active = hasattr(bot_char, "shield") and bot_char.shield.block_timer > 0
            bot_crouching = getattr(bot_char, "crouch_timer", 0) > 0
            if not bot_shield_active and not bot_sword_busy and not bot_crouching:
                if random.random() < reflex_rate:
                    self.last_melee_reflex_time = now
                    if hasattr(bot_char, "action_queue"):
                        bot_char.action_queue.clear()
                    if _needs_flip(bot_char, player_char):
                        bot_char.direction = 1 if player_char.x > bot_char.x else -1
                    bot_energy = getattr(bot_char, "energy", 100)
                    shield_broken = _is_shield_broken(bot_char)
                    if getattr(player_char.sword, "is_heavy", False):
                        # Close-quarters heavy perception: avoid shield shatter; Tier 3 uses O(1) rollout
                        heavy_cands = []
                        if real_dist >= 65 and bot_energy >= 10:
                            heavy_cands.append((("dodge", 2), 0.90))
                        if bot_energy >= 5:
                            heavy_cands.append((("swing", 0), 0.45))
                        if not shield_broken and bot_energy >= 10:
                            heavy_cands.append((("block", 0), 0.15))
                        heavy_cands.append((("crouch", 0), 0.25))
                        if self.avatar_level == "3":
                            if not active_spells and (bot_char.x <= 130 or bot_char.x >= 670):
                                heavy_cands.append((("long_jump", 4), 0.50))
                            resp_act, resp_param = self.brain.choose_tier3_rollout_action(
                                [a for a, _ in heavy_cands],
                                **self._tier3_rollout_kwargs(bot_char, player_char, active_spells, context_tag="MELEE_DEF"),
                            )
                        else:
                            resp_act, resp_param = self.brain.choose_learned_response(
                                "MELEE_DEF", heavy_cands, self_energy=bot_energy, secondary_key=dist_cat, shield_broken=shield_broken
                            )
                        if resp_act == "block":
                            if not _trigger_shield_block(bot_char):
                                resp_act, resp_param = ("crouch", 0)
                                execute_action(bot_char, resp_act, resp_param)
                        else:
                            execute_action(bot_char, resp_act, resp_param)
                        if resp_act == "dodge" and self.avatar_level == "3" and bot_energy >= 45:
                            execute_action(bot_char, "dash", 2)
                            execute_action(bot_char, "heavy_attack" if bot_energy >= 70 else "swing", 0)
                        self._record_bot_decision(dist_cat, resp_act, resp_param, "MELEE_DEF")
                    else:
                        # Light melee perception: Tier 3 uses O(1) rollout, Tier 1/2 use learned response
                        melee_cands = [
                            (("block", 0), 0.85),
                            (("swing", 0), 0.70),
                            (("dodge", 2), 0.45),
                            (("crouch", 0), 0.10),
                        ]
                        if self.avatar_level == "3" and bot_energy >= 45:
                            melee_cands.append((("heavy_attack", 0), 0.40))
                        if self.avatar_level == "3":
                            if not active_spells and (bot_char.x <= 130 or bot_char.x >= 670):
                                melee_cands.append((("long_jump", 4), 0.35))
                            resp_act, resp_param = self.brain.choose_tier3_rollout_action(
                                [a for a, _ in melee_cands],
                                **self._tier3_rollout_kwargs(bot_char, player_char, active_spells, context_tag="MELEE_DEF"),
                            )
                        else:
                            resp_act, resp_param = self.brain.choose_learned_response(
                                "MELEE_DEF", melee_cands, self_energy=bot_energy, secondary_key=dist_cat, shield_broken=shield_broken
                            )
                        if resp_act == "block":
                            if _trigger_shield_block(bot_char):
                                if self.avatar_level == "3" and getattr(bot_char, "energy", 0) >= 25:
                                    execute_action(bot_char, "heavy_attack" if (bot_char.energy >= 75 and random.random() < 0.30) else "swing", 0)
                                elif self.avatar_level == "2" and getattr(bot_char, "energy", 0) >= 25:
                                    execute_action(bot_char, "swing", 0)
                            elif bot_energy >= 5:
                                resp_act, resp_param = ("swing", 0)
                                execute_action(bot_char, resp_act, resp_param)
                            else:
                                resp_act, resp_param = ("crouch", 0)
                                execute_action(bot_char, resp_act, resp_param)
                        else:
                            execute_action(bot_char, resp_act, resp_param)
                            if resp_act == "dodge" and self.avatar_level in ("2", "3") and getattr(bot_char, "energy", 0) >= 25:
                                execute_action(bot_char, "swing", 0)
                        self._record_bot_decision(dist_cat, resp_act, resp_param, "MELEE_DEF")
                    self.last_decision_time = now - (self.decision_interval * 0.45) if self.avatar_level == "3" else now
                    return

        # 3. IN-FLIGHT SPELL REFLEX (Reacts with Shield Deflection, Harmonic Barrier, or Low Duck — NEVER JUMPS!)
        current_spell_ids = {id(s) for s in active_spells}
        self.evaded_spell_ids = {sid for sid in self.evaded_spell_ids if sid in current_spell_ids}

        evasion_cd = 0.20 if (getattr(self, "is_enraged", False) or self.avatar_level == "3") else (0.35 if self.avatar_level == "2" else 0.55)
        if active_spells and (now - self.last_evasion_time > evasion_cd):
            for s in active_spells:
                s_id = id(s)
                if s_id in self.evaded_spell_ids:
                    continue
                if s.get("has_hit", False):
                    self.evaded_spell_ids.add(s_id)
                    continue

                s_owner = s.get("owner")
                if s_owner is not None and getattr(s_owner, "x", None) != bot_char.x:
                    stype = s.get("type", "")
                    sx = s.get("x", 0)
                    sdir = s.get("dir", 0)
                    incoming = (sdir == 1 and sx < bot_char.x) or (sdir == -1 and sx > bot_char.x)
                    if incoming and abs(sx - bot_char.x) < 160:
                        evasion_rate = 1.0 if getattr(self, "is_enraged", False) else (0.95 if self.avatar_level == "3" else (0.75 if self.avatar_level == "2" else 0.20))
                        self.evaded_spell_ids.add(s_id)
                        if random.random() < evasion_rate:
                            self.last_evasion_time = now
                            if hasattr(bot_char, "action_queue"):
                                bot_char.action_queue.clear()
                            if _needs_flip(bot_char, player_char):
                                bot_char.direction = 1 if player_char.x > bot_char.x else -1

                            bot_energy = getattr(bot_char, "energy", 100)
                            shield_broken = _is_shield_broken(bot_char)
                            if stype in ("sin_wave", "cos_wave"):
                                # Wave perception hardcoded; response chosen dynamically from learned rewards + priors
                                fusion_chance = 0.65 if getattr(self, "is_enraged", False) else (0.50 if self.avatar_level == "3" else 0.35)
                                counter_act = "cos_wave" if stype == "sin_wave" else "sin_wave"
                                counter_pwr = 60 if self.avatar_level == "3" else 45
                                wave_cands = []
                                if bot_energy >= 50 and real_dist >= 140:
                                    wave_cands.append(((counter_act, counter_pwr), 0.55 + 0.40 * fusion_chance))
                                    wave_cands.append((("sec_barrier", 45), 0.50))
                                if not shield_broken and bot_energy >= 10:
                                    wave_cands.append((("block", 0), 0.80))
                                wave_cands.append((("crouch", 0), 0.25))
                                resp_act, resp_param = self.brain.choose_learned_response(
                                    "WAVE_DEF", wave_cands, self_energy=bot_energy, secondary_key=dist_cat, shield_broken=shield_broken
                                )
                                execute_action(bot_char, resp_act, resp_param)
                                if resp_act in ("cos_wave", "sin_wave"):
                                    if self.avatar_level == "3" and real_dist > 150:
                                        execute_action(bot_char, "run", 3)
                                    if hasattr(bot_char, "say") and random.random() < 0.35:
                                        bot_char.say("Trig Fusion Counter! ⚡")
                                elif resp_act == "block" and self.avatar_level == "3" and real_dist > 115:
                                    execute_action(bot_char, "run", 3)
                                self._record_bot_decision(dist_cat, resp_act, resp_param, "WAVE_DEF")
                                self.last_decision_time = now - (self.decision_interval * 0.65) if self.avatar_level == "3" else now
                                return

                            elif stype == "tan_spike":
                                # Ground spikes avoided via rolling back or running away (NEVER JUMP into air!)
                                spike_act, spike_param = ("dodge", 2) if bot_energy >= 10 else ("run", 2)
                                execute_action(bot_char, spike_act, spike_param)
                                if self.avatar_level == "3" and real_dist > 140:
                                    execute_action(bot_char, "run", 3)
                                self._record_bot_decision(dist_cat, spike_act, spike_param, "WAVE_DEF")
                                self.last_decision_time = now - (self.decision_interval * 0.6) if self.avatar_level == "3" else now
                                return

                            elif stype == "throw_sword":
                                if bot_energy >= 10 and hasattr(bot_char, "shield") and not shield_broken:
                                    ts_act, ts_param = ("block", 0)
                                elif shield_broken and bot_energy >= 10:
                                    ts_act, ts_param = ("dodge", 2)
                                else:
                                    ts_act, ts_param = ("crouch", 0)
                                execute_action(bot_char, ts_act, ts_param)
                                # Opponent is disarmed while sword flies: immediately close in and punish!
                                if self.avatar_level == "3":
                                    if real_dist <= 165 and bot_energy >= 45:
                                        execute_action(bot_char, "dash", 2)
                                        execute_action(bot_char, "heavy_attack", 0)
                                    elif real_dist > 165 and bot_energy >= 40:
                                        execute_action(bot_char, "run", 3)
                                        execute_action(bot_char, "tan_spike", 60)
                                    else:
                                        execute_action(bot_char, "run", 4)
                                elif self.avatar_level == "2" and real_dist > 120:
                                    execute_action(bot_char, "run", 3)
                                self._record_bot_decision(dist_cat, ts_act, ts_param, "WAVE_DEF")
                                self.last_decision_time = now - (self.decision_interval * 0.65) if self.avatar_level == "3" else now
                                return

        # 4. CAST-LAG PUNISHMENT (Punish vulnerable player during spell casting animation)
        is_player_casting = getattr(player_char, "cast_timer", 0) > 0
        if self.avatar_level in ("2", "3") and is_player_casting:
            if now - self.last_decision_time > 0.30:
                bot_energy = getattr(bot_char, "energy", 100)
                if hasattr(bot_char, "action_queue"):
                    bot_char.action_queue.clear()
                _ensure_facing_player(bot_char, player_char)
                
                # Sprint forward for FREE (run costs 0 energy!)
                if real_dist > 130:
                    execute_action(bot_char, "run", 4)
                elif real_dist <= 85:
                    if bot_energy >= 35:
                        execute_action(bot_char, "heavy_attack", 0)
                    elif bot_energy >= 5:
                        execute_action(bot_char, "attack", 0)
                elif bot_energy >= 45:
                    execute_action(bot_char, "dash", 2)
                    execute_action(bot_char, "attack", 0)
                self.last_decision_time = now
                if hasattr(bot_char, "say") and random.random() < 0.30:
                    bot_char.say("Punishing casting lag! ⚡")
                return

        # Clear stalled action queue if bot doesn't have energy to execute it
        if hasattr(bot_char, "action_queue") and len(bot_char.action_queue) > 0:
            if getattr(bot_char, "energy", 100) < 10 and (now - self.last_decision_time > 1.0):
                bot_char.action_queue.clear()

        # Auto-correct facing on queued actions when idle from swings/blocks/casts
        if (
            hasattr(bot_char, "action_queue")
            and len(bot_char.action_queue) > 0
            and _needs_flip(bot_char, player_char)
            and (not hasattr(bot_char, "sword") or bot_char.sword.attack_state == 0)
            and (not hasattr(bot_char, "shield") or bot_char.shield.block_timer == 0)
            and getattr(bot_char, "cast_timer", 0) == 0
            and bot_char.action_queue[0][0] != "flip"
        ):
            bot_char.action_queue.insert(0, ("flip",))

        # 5. Check if bot is busy executing an ongoing animation
        # Note: Normal 30px knockback displacement does not lock out tactical decisions
        is_busy = (
            abs(bot_char.x - bot_char.target_x) > 40
            or bot_char.y < 470
            or bot_char.jump_pixel != 0
            or (hasattr(bot_char, "sword") and bot_char.sword.attack_state != 0)
            or (hasattr(bot_char, "shield") and bot_char.shield.block_timer > 0)
            or getattr(bot_char, "crouch_timer", 0) > 0
            or getattr(bot_char, "cast_timer", 0) > 0
            or (hasattr(bot_char, "action_queue") and len(bot_char.action_queue) > 0)
        )
        if is_busy:
            return

        # 5. Pacing delay: enforces fast, responsive decision making (Tier 3 tightens in active threat range)
        eff_interval = (
            min(self.decision_interval, 0.14)
            if (self.avatar_level == "3" and (real_dist < 220 or active_spells))
            else self.decision_interval
        )
        if now - self.last_decision_time < eff_interval:
            return

        self.last_decision_time = now
        self.decision_interval = random.uniform(*self.interval_range)

        # 6. Decide and execute predictive counter action
        try:
            b_energy = getattr(bot_char, "energy", 100)
            player_disarmed = not getattr(player_char, "has_sword", True)
            player_camping = (now - getattr(self, "last_player_aggro_time", now)) > 2.2

            # Grandmaster Punish Override: exploit disarmed opponent or passive energy-camping!
            if _needs_flip(bot_char, player_char):
                execute_action(bot_char, "flip", 0)
                action_name, param = ("flip", 0)
            elif self.avatar_level == "3" and player_disarmed and real_dist <= 170 and b_energy >= 30:
                if real_dist > 85:
                    execute_action(bot_char, "dash", 2)
                execute_action(bot_char, "heavy_attack" if b_energy >= 45 else "swing", 0)
                action_name, param = ("heavy_attack", 0)
            elif self.avatar_level == "3" and player_camping and real_dist > 115 and not active_spells:
                if real_dist <= 165 and b_energy >= 45:
                    execute_action(bot_char, "dash", 3)
                    execute_action(bot_char, "heavy_attack" if b_energy >= 60 else "swing", 0)
                    action_name, param = ("dash", 3)
                elif b_energy >= 70 and random.random() < 0.45:
                    execute_action(bot_char, "tan_spike", 65)
                    execute_action(bot_char, "run", 3)
                    action_name, param = ("tan_spike", 65)
                else:
                    execute_action(bot_char, "run", 4)
                    action_name, param = ("run", 4)
            else:
                action_name, param = self.brain.decide_bot_action(
                    real_dist,
                    bot_char.heart,
                    player_char.heart,
                    b_energy,
                    player_char.energy,
                    self_x=bot_char.x,
                    enemy_x=player_char.x,
                    self_direction=bot_char.direction,
                    active_spells=active_spells,
                    current_frame=getattr(room.engine, "frame_count", None),
                    shield_broken=_is_shield_broken(bot_char),
                )
                if self.avatar_level == "3" and action_name != "flip":
                    pred = self.brain.predict_player_next_move(dist_cat)
                    pred_act = pred[0] if pred else None
                    rollout_cands = [
                        (action_name, param),
                        ("swing", 0),
                        ("heavy_attack", 0),
                        ("block", 0),
                        ("dodge", 2),
                        ("crouch", 0),
                        ("dash", 2),
                        ("run", 3),
                        ("sec_barrier", 45),
                        ("tan_spike", 55),
                        ("cos_wave", 45),
                        ("sin_wave", 45),
                    ]
                    if not active_spells and (bot_char.x <= 130 or bot_char.x >= 670):
                        rollout_cands.append(("long_jump", 4))
                    action_name, param = self.brain.choose_tier3_rollout_action(
                        rollout_cands,
                        **self._tier3_rollout_kwargs(
                            bot_char, player_char, active_spells, pred_action=pred_act, context_tag=dist_cat
                        ),
                    )
                if action_name == "block" and _is_shield_broken(bot_char):
                    action_name, param = ("dodge", 2) if b_energy >= 10 else ("crouch", 0)
                if action_name == "crouch":
                    if now - getattr(self, "last_crouch_time", 0.0) < 2.2:
                        action_name, param = ("run", 2) if self.avatar_level == "3" and real_dist > 90 else ("move", 1)
                    else:
                        self.last_crouch_time = now
                if self.avatar_level == "3" and action_name == "dodge" and b_energy >= 55 and real_dist > 110:
                    # Grandmaster stays in attack range instead of back-pedaling into a stall
                    action_name, param = ("run", 3)
                execute_action(bot_char, action_name, param)
                self._record_bot_decision(dist_cat, action_name, param, dist_cat)

            # --- DEADLY MICRO-COMBOS & BLOCK RIPOSTES (Energy-Disciplined) ---
            if self.avatar_level in ("2", "3") and hasattr(bot_char, "energy"):
                b_energy = bot_char.energy
                min_combo_energy = 40 if self.avatar_level == "3" else 45
                if b_energy >= min_combo_energy:
                    combo_chance = (0.88 if getattr(self, "is_enraged", False) else 0.70) if self.avatar_level == "3" else (0.75 if getattr(self, "is_enraged", False) else 0.50)
                    melee_reach = 115 if self.avatar_level == "3" else 85

                    if real_dist <= melee_reach and random.random() < combo_chance:
                        # Crush shielded opponent immediately with heavy_attack
                        if hasattr(player_char, "shield") and player_char.shield.block_timer > 0:
                            if real_dist > 85:
                                execute_action(bot_char, "dash", 1)
                            if b_energy >= 30 and action_name != "heavy_attack":
                                execute_action(bot_char, "heavy_attack", 0)
                        elif action_name in ("block", "dodge"):
                            # Fast 5-energy swing riposte by default; reserve heavy for >= 65 energy
                            if real_dist > 85:
                                execute_action(bot_char, "dash", 1)
                            execute_action(bot_char, "heavy_attack" if b_energy >= 65 else "swing", 0)
                        elif action_name == "heavy_attack" and b_energy >= 20:
                            execute_action(bot_char, "swing", 0)
                        elif action_name in ("swing", "attack") and b_energy >= 20:
                            if self.avatar_level == "3" and b_energy >= 65 and random.random() < 0.40:
                                execute_action(bot_char, "heavy_attack", 0)
                            else:
                                execute_action(bot_char, "swing" if action_name == "attack" else "attack", 0)

                    elif real_dist <= 150 and random.random() < combo_chance:
                        # Follow gap-closers straight into a strike
                        if action_name in ("dash", "run") and b_energy >= 20:
                            if hasattr(player_char, "shield") and player_char.shield.block_timer > 0 and b_energy >= 35:
                                execute_action(bot_char, "heavy_attack", 0)
                            else:
                                execute_action(bot_char, "swing", 0)
        except Exception as e:
            logger.error(f"SACE decision error: {e}")

        # 7. Periodic intellectual banter
        if now - self.last_banter_time > 10 and random.random() < 0.40:
            self.last_banter_time = now
            if hasattr(bot_char, "say"):
                bot_char.say(random.choice(self.banter_phrases))
