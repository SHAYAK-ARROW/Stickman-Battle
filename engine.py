import math
import logging

logger = logging.getLogger("stickman_battle.engine")

WAVE_DURATION_FRAMES = 120  # Two seconds at the 60 FPS simulation rate.
WAVE_SPEED = 3
WAVE_AMPLITUDE = 55


def _spell_damage(power):
    """Map 1-10 spell intensity to a balanced 1-3 hearts of damage."""
    return max(1, min(3, (int(power) + 3) // 4))


class GameEngine:
    def __init__(self):
        self.players = []
        self.weapons = []
        self.shields = []
        self.spells = []
        self.clash_event = False
        self.combat_events = []
        self.last_hit_player = None

    def add_player(self, *player_list):
        for player in player_list:
            self.players.append(player)

    def update(self):
        self.combat_events = []
        self.clash_event = False
        # Match game over check
        is_game_over = any(player.heart <= 0 for player in self.players)
    
        # Gradual Energy Regeneration (0.08 per tick ≈ 5 energy / sec at 60 FPS)
        # Energy FREEZES immediately on match over: dead or finished fighters never regenerate!
        if not is_game_over:
            for player in self.players:
                if hasattr(player, 'energy') and player.energy < 100 and player.heart > 0:
                    player.energy = min(100.0, player.energy + 0.08)

        for player in self.players:
            # Game over: clear actions and stop
            if is_game_over:
                if hasattr(player, 'action_queue') and player.action_queue:
                    player.action_queue.clear()
                player.target_x = player.x
            
            # Action Queue Processor: idle check
            is_moving = (player.x != player.target_x)
            is_airborne = (player.y < 470 or player.jump_pixel != 0)
            is_attacking = (hasattr(player, 'sword') and player.sword.attack_state != 0)
            is_blocking = (hasattr(player, 'shield') and player.shield.block_timer > 0)
            is_crouching = (getattr(player, 'crouch_timer', 0) > 0)
            is_casting = (getattr(player, 'cast_timer', 0) > 0)
            
            # Airborne Combat Enabled: aerial attacks, swings, spells, and blocks are allowed mid-air!
            # Only ground movement (move, run, dash, dodge, crouch, jump) requires solid ground contact.
            next_action = player.action_queue[0][0] if (hasattr(player, 'action_queue') and player.action_queue) else None
            is_busy = is_moving or is_attacking or is_blocking or is_crouching or is_casting
            if next_action in ('move', 'run', 'dash', 'dodge', 'crouch', 'jump', 'long_jump'):
                is_busy = is_busy or is_airborne
            
            if not is_game_over and not is_busy and hasattr(player, 'action_queue') and player.action_queue:
                player.execute_next_action()

            # Movement interpolation
            if player.x != player.target_x:
                speed = getattr(player, 'speed_x', 2)
                if abs(player.x - player.target_x) <= speed:
                    player.x = player.target_x
                    player.speed_x = 2
                elif player.x > player.target_x:
                    player.x -= speed
                elif player.x < player.target_x:
                    player.x += speed
                    
            if player.y != player.target_y:
                if player.y > player.target_y:
                    player.y -= 2
                elif player.y < player.target_y:
                    player.y += 2
                    
            # Physics and Gravity
            player.y += player.jump_pixel
                                
            # x boundary (hitbox) with Wall-Pinning Rebound
            if player.x <= 85:
                player.x = 85
                if player.target_x < 85:
                    # Knockback pushed player into left wall: rebound slightly towards arena center to break corner lock
                    player.target_x = 110
                    player.speed_x = 3
                else:
                    player.target_x = max(85, player.target_x)
            elif player.x >= 715:
                player.x = 715
                if player.target_x > 715:
                    # Knockback pushed player into right wall: rebound slightly towards arena center
                    player.target_x = 690
                    player.speed_x = 3
                else:
                    player.target_x = min(715, player.target_x)
                
            # y boundary and Gravity check
            if player.y < 20:          
                player.y = 20
                player.target_y = 20
                player.jump_pixel = 0
            elif player.y >= 470:        
                player.y = 470
                player.target_y = 470
                player.jump_pixel = 0
            else:
                player.jump_pixel += 1
                
            # Sword Animation State Machine (supports attack, swing, heavy_attack)
            if hasattr(player, 'sword'):
                sword = player.sword
                is_heavy = getattr(sword, 'is_heavy', False)
                is_swing = getattr(sword, 'is_swing', False)
                
                if is_swing:
                    speed_angle = 14  # Swift horizontal slash
                elif is_heavy:
                    # Dramatic windup, snappy cleave downswing, clean recovery
                    if sword.attack_state == 2:
                        speed_angle = 15
                    elif sword.attack_state == 3:
                        speed_angle = 9
                    else:
                        speed_angle = 7
                else:
                    speed_angle = 8   # Normal slash
                
                if sword.sword_angle != sword.target_angle:
                    if sword.sword_angle > sword.target_angle:
                        sword.sword_angle -= speed_angle
                        if sword.sword_angle < sword.target_angle:
                            sword.sword_angle = sword.target_angle
                    elif sword.sword_angle < sword.target_angle:
                        sword.sword_angle += speed_angle
                        if sword.sword_angle > sword.target_angle:
                            sword.sword_angle = sword.target_angle
                            
                # State transition when target angle is reached
                if sword.sword_angle == sword.target_angle:
                    if sword.attack_state == 1:
                        sword.attack_state = 2
                        if is_swing:
                            sword.target_angle = 45  # Quick jab slash
                        elif is_heavy:
                            sword.target_angle = 75  # Full cleave
                        else:
                            sword.target_angle = 60  # Standard slash
                    elif sword.attack_state == 2:
                        sword.attack_state = 3
                        sword.target_angle = 0   # Return
                    elif sword.attack_state == 3:
                        sword.attack_state = 0   # Idle
                        sword.is_heavy = False
                        sword.is_swing = False

            # Shield Block Timer, Shatter Cooldown & Queued Attack
            if hasattr(player, 'shield'):
                shield = player.shield
                if getattr(shield, 'broken_timer', 0) > 0:
                    shield.broken_timer -= 1
                if shield.block_timer > 0:
                    shield.block_timer -= 1
                    if shield.block_timer == 0:
                        shield.shield_angel = 45
                        if hasattr(player, 'sword') and player.sword.attack_queued:
                            player.sword.attack_queued = False
                            player.sword.attack_state = 1
                            if getattr(player.sword, 'is_heavy', False):
                                player.sword.target_angle = -70
                            elif getattr(player.sword, 'is_swing', False):
                                player.sword.target_angle = -15
                            else:
                                player.sword.target_angle = -40

            # Crouch / Duck timer
            if getattr(player, 'crouch_timer', 0) > 0:
                player.crouch_timer -= 1

            # Defensive spell auras
            if getattr(player, 'barrier_timer', 0) > 0:
                player.barrier_timer -= 1

            if getattr(player, 'dome_timer', 0) > 0:
                player.dome_timer -= 1

            if getattr(player, 'cast_timer', 0) > 0:
                player.cast_timer -= 1

            # Speech bubble timer
            if hasattr(player, 'speech_timer') and player.speech_timer > 0:
                player.speech_timer -= 1
                if player.speech_timer == 0:
                    player.speech_text = ""

            # Drain pending spells into engine
            if hasattr(player, 'pending_spells') and player.pending_spells:
                for sp in player.pending_spells:
                    sp['t'] = 0
                    sp['origin_y'] = player.y + 45
                    if sp.get('type') in ('sin_wave', 'cos_wave'):
                        sp['origin_x'] = player.x + (35 * player.direction)
                        sp['x'] = sp['origin_x']
                        sp['y'] = sp['origin_y']
                    self.spells.append(sp)
                player.pending_spells.clear()
        
        # --- MELEE SWORD COLLISION & DAMAGE (DYNAMIC SWORD & SHIELD LENGTH) ---
        if not is_game_over and len(self.players) >= 2:
            p1 = self.players[0]
            p2 = self.players[1]
            dx = abs(p1.x - p2.x)
            dy = abs(p1.y - p2.y)
            
            # Dynamic sword clash range based on actual weapon lengths (dy <= 110 accommodates jumping clashes)
            p1_slen = getattr(p1.sword, 'sword_length', 50)
            p2_slen = getattr(p2.sword, 'sword_length', 50)
            sword_range = (dx <= (p1_slen + p2_slen + 65) and dy <= 110)
            
            # Dynamic reach against opponent's body based on attacker's sword length
            # Stickman height spans 150px (y-20 to y+130), dy <= 110 ensures clean hits against airborne or crouching foes
            p1_body_range = (dx <= (p1_slen + 60) and dy <= 110)
            p2_body_range = (dx <= (p2_slen + 60) and dy <= 110)

            # Close-quarters & point-blank facing check:
            # Allows hits if enemy steps inside the blade reach or slightly overlaps attacker (up to 25px behind)
            p1_facing_p2 = (p1.direction == 1 and p2.x >= (p1.x - 25)) or (p1.direction == -1 and p2.x <= (p1.x + 25))
            p2_facing_p1 = (p2.direction == 1 and p1.x >= (p2.x - 25)) or (p2.direction == -1 and p1.x <= (p2.x + 25))
            
            # Attacking only if fighter actually has sword in hand!
            p1_slashing = (hasattr(p1, 'sword') and getattr(p1, 'has_sword', True) and p1.sword.attack_state == 2 and not getattr(p1.sword, 'has_hit', False))
            p2_slashing = (hasattr(p2, 'sword') and getattr(p2, 'has_sword', True) and p2.sword.attack_state == 2 and not getattr(p2.sword, 'has_hit', False))
            
            # Case 1: Both attack simultaneously -> SWORD CLASH!
            if sword_range and p1_slashing and p2_slashing and p1_facing_p2 and p2_facing_p1:
                p1.sword.has_hit = True
                p2.sword.has_hit = True
                self.clash_event = True
                p1.target_x -= 20 * p1.direction
                p2.target_x -= 20 * p2.direction
                p1.speed_x = 4
                p2.speed_x = 4
                clash_x = (p1.x + p2.x) / 2.0
                clash_y = (p1.y + p2.y) / 2.0 + 40
                self.combat_events.append({'type': 'sword_clash', 'x': round(clash_x, 1), 'y': round(clash_y, 1)})
                logger.info("--- SWORD CLASH! ---")
                
            # Case 2: Player 1 attacks Player 2
            elif p1_body_range and p1_slashing and p1_facing_p2:
                p1.sword.has_hit = True
                is_heavy = getattr(p1.sword, 'is_heavy', False)
                p2_crouching = getattr(p2, 'crouch_timer', 0) > 0
                p2_blocking = hasattr(p2, 'shield') and p2.shield.block_timer > 0 and p2_facing_p1
                p2_shield_len = getattr(p2.shield, 'shield_length', 40)
                
                if p2_crouching:
                    self.combat_events.append({'type': 'evasion', 'defender': 2, 'attacker': 1, 'weapon': 'sword'})
                    logger.info("--- PLAYER 2 CROUCHED/DUCKED! Attack missed! ---")
                elif p2_blocking:
                    if is_heavy:
                        if hasattr(p2.shield, 'shatter'):
                            p2.shield.shatter()
                        else:
                            p2.shield.block_timer = 0
                        p2.heart = max(0, p2.heart - 1)
                        p2.target_x += 45 * p1.direction
                        p2.speed_x = 5
                        self.combat_events.append({'type': 'shield_break', 'defender': 2, 'attacker': 1, 'damage': 1})
                        logger.info("--- HEAVY ATTACK BROKE SHIELD! 1 DAMAGE! ---")
                    elif p2_shield_len < 25:
                        # Shield is too small (<25px) to block strike
                        p2.heart = max(0, p2.heart - 1)
                        p2.target_x += 30 * p1.direction
                        p2.speed_x = 4
                        self.combat_events.append({'type': 'damage_hit', 'target': 2, 'attacker': 1, 'damage': 1, 'is_heavy': False, 'reason': 'shield_too_small'})
                        logger.info("--- SHIELD TOO SMALL TO BLOCK! 1 DAMAGE! ---")
                    else:
                        self.combat_events.append({'type': 'shield_block', 'defender': 2, 'attacker': 1, 'weapon': 'sword'})
                        logger.info("--- PLAYER 2 BLOCKED WITH SHIELD! ---")
                else:
                    dmg = 2 if is_heavy else 1
                    p2.heart = max(0, p2.heart - dmg)
                    p2.target_x += (50 if is_heavy else 30) * p1.direction
                    p2.speed_x = (5 if is_heavy else 4)
                    self.combat_events.append({'type': 'damage_hit', 'target': 2, 'attacker': 1, 'damage': dmg, 'is_heavy': is_heavy, 'weapon': 'sword'})
                    logger.info(f"--- PLAYER 2 HIT! Damage: {dmg}, Hearts left: {p2.heart} ---")
                    
            # Case 3: Player 2 attacks Player 1
            elif p2_body_range and p2_slashing and p2_facing_p1:
                p2.sword.has_hit = True
                is_heavy = getattr(p2.sword, 'is_heavy', False)
                p1_crouching = getattr(p1, 'crouch_timer', 0) > 0
                p1_blocking = hasattr(p1, 'shield') and p1.shield.block_timer > 0 and p1_facing_p2
                p1_shield_len = getattr(p1.shield, 'shield_length', 40)
                
                if p1_crouching:
                    self.combat_events.append({'type': 'evasion', 'defender': 1, 'attacker': 2, 'weapon': 'sword'})
                    logger.info("--- PLAYER 1 CROUCHED/DUCKED! Attack missed! ---")
                elif p1_blocking:
                    if is_heavy:
                        if hasattr(p1.shield, 'shatter'):
                            p1.shield.shatter()
                        else:
                            p1.shield.block_timer = 0
                        p1.heart = max(0, p1.heart - 1)
                        p1.target_x += 45 * p2.direction
                        p1.speed_x = 5
                        self.combat_events.append({'type': 'shield_break', 'defender': 1, 'attacker': 2, 'damage': 1})
                        logger.info("--- HEAVY ATTACK BROKE SHIELD! 1 DAMAGE! ---")
                    elif p1_shield_len < 25:
                        p1.heart = max(0, p1.heart - 1)
                        p1.target_x += 30 * p2.direction
                        p1.speed_x = 4
                        self.combat_events.append({'type': 'damage_hit', 'target': 1, 'attacker': 2, 'damage': 1, 'is_heavy': False, 'reason': 'shield_too_small'})
                        logger.info("--- SHIELD TOO SMALL TO BLOCK! 1 DAMAGE! ---")
                    else:
                        self.combat_events.append({'type': 'shield_block', 'defender': 1, 'attacker': 2, 'weapon': 'sword'})
                        logger.info("--- PLAYER 1 BLOCKED WITH SHIELD! ---")
                else:
                    dmg = 2 if is_heavy else 1
                    p1.heart = max(0, p1.heart - dmg)
                    p1.target_x += (50 if is_heavy else 30) * p2.direction
                    p1.speed_x = (5 if is_heavy else 4)
                    self.combat_events.append({'type': 'damage_hit', 'target': 1, 'attacker': 2, 'damage': dmg, 'is_heavy': is_heavy, 'weapon': 'sword'})
                    logger.info(f"--- PLAYER 1 HIT! Damage: {dmg}, Hearts left: {p1.heart} ---")
                    
            # Cooldown reset
            if hasattr(p1, 'sword') and p1.sword.attack_state == 0:
                p1.sword.has_hit = False
            if hasattr(p2, 'sword') and p2.sword.attack_state == 0:
                p2.sword.has_hit = False

        # --- SPELLS & RANGED PROJECTILES UPDATE & COLLISION ---
        if not is_game_over and len(self.players) >= 2:
            # 1. Update positions for trajectory waves first to enable mid-air collision checks
            for s in self.spells:
                stype = s.get('type')
                if stype in ('sin_wave', 'cos_wave'):
                    phase = (2 * math.pi * s['t']) / WAVE_DURATION_FRAMES
                    s['x'] = s['origin_x'] + (WAVE_SPEED * s['t'] * s['dir'])
                    amplitude = WAVE_AMPLITUDE * (0.3 + 0.07 * s.get('power', 1))
                    trig_val = math.sin(phase) if stype == 'sin_wave' else math.cos(phase)
                    s['y'] = s['origin_y'] - amplitude * trig_val

            # 2. Mid-Air Spell vs Spell Collision (Trig Fusion: Sin + Cos = Tangent Spike + Shockwave!)
            spells_to_remove = set()
            fusion_spells_to_add = []
            active_projectiles = [s for s in self.spells if s.get('type') in ('sin_wave', 'cos_wave', 'throw_sword')]
            
            for i in range(len(active_projectiles)):
                for j in range(i + 1, len(active_projectiles)):
                    s1 = active_projectiles[i]
                    s2 = active_projectiles[j]
                    if id(s1) in spells_to_remove or id(s2) in spells_to_remove:
                        continue
                    if s1.get('owner') == s2.get('owner'):
                        continue  # Friendly spells don't collide
                    
                    dx = abs(s1.get('x', 0) - s2.get('x', 0))
                    dy = abs(s1.get('y', 0) - s2.get('y', 0))
                    if dx <= 35 and dy <= 55:
                        t1, t2 = s1.get('type'), s2.get('type')
                        
                        # --- FUSION: SIN + COS = TANGENT SPIKE + SHOCKWAVE! ---
                        if {t1, t2} == {'sin_wave', 'cos_wave'}:
                            spells_to_remove.add(id(s1))
                            spells_to_remove.add(id(s2))
                            clash_x = (s1.get('x', 400) + s2.get('x', 400)) / 2.0
                            clash_y = (s1.get('y', 470) + s2.get('y', 470)) / 2.0
                            power = max(s1.get('power', 1), s2.get('power', 1))
                            
                            # 1. Tangent Spike erupts vertically from ground
                            fusion_spells_to_add.append({
                                'type': 'tan_spike',
                                'target_x': clash_x,
                                'x': clash_x,
                                'y': 560,
                                'power': power,
                                'owner': None,
                                't': 0,
                                'dir': 1,
                                'is_fusion': True
                            })
                            # 2. Harmonic Energy Shockwave expands radially
                            fusion_spells_to_add.append({
                                'type': 'shockwave',
                                'x': clash_x,
                                'y': clash_y,
                                'radius': 12,
                                'max_radius': 115,
                                'power': power,
                                't': 0
                            })
                            # Shockwave knocks back nearby fighters
                            for pl in self.players:
                                if abs(pl.x - clash_x) <= 90:
                                    pl.target_x += (30 if pl.x >= clash_x else -30)
                                    pl.speed_x = 4
                            self.combat_events.append({'type': 'trig_fusion', 'x': round(clash_x, 1), 'y': round(clash_y, 1), 'power': power})
                            logger.info(f"--- ⚡ TRIG FUSION! SIN + COS COLLIDED AT X={int(clash_x)} -> TANGENT SPIKE & SHOCKWAVE ERUPTED! ---")
                            
                        # --- MUTUAL CANCELLATION: SAME WAVE VS SAME WAVE ---
                        elif (t1 == t2) and t1 in ('sin_wave', 'cos_wave'):
                            spells_to_remove.add(id(s1))
                            spells_to_remove.add(id(s2))
                            clash_x = (s1.get('x', 400) + s2.get('x', 400)) / 2.0
                            clash_y = (s1.get('y', 470) + s2.get('y', 470)) / 2.0
                            fusion_spells_to_add.append({
                                'type': 'shockwave',
                                'x': clash_x,
                                'y': clash_y,
                                'radius': 8,
                                'max_radius': 45,
                                'power': 1,
                                't': 0
                            })
                            self.combat_events.append({'type': 'wave_clash', 'x': round(clash_x, 1), 'y': round(clash_y, 1)})
                            logger.info(f"--- 💥 WAVE CLASH! Two {t1} waves neutralized each other! ---")
                            
                        # --- SWORD CUT: THROWN SWORD SLICES WAVE ---
                        elif 'throw_sword' in (t1, t2) and ('sin_wave' in (t1, t2) or 'cos_wave' in (t1, t2)):
                            wave_spell = s1 if t1 != 'throw_sword' else s2
                            spells_to_remove.add(id(wave_spell))
                            self.combat_events.append({'type': 'spell_slice', 'spell': wave_spell.get('type')})
                            logger.info("--- 🗡️ THROWN SWORD SLICED SPELL IN MID-AIR! ---")

            remaining_spells = []
            for s in self.spells:
                if id(s) in spells_to_remove:
                    continue
                s['t'] += 1
                stype = s['type']
                owner = s.get('owner')
                enemy = self.players[1] if owner == self.players[0] else self.players[0]
                enemy_idx = 2 if enemy == self.players[1] else 1
                remove_spell = False
                
                if stype == 'throw_sword':
                    if not s.get('returning', False):
                        # Outward flight (max 280px range, fair tactical distance)
                        s['x'] += 14 * s['dir']
                        s['distance_traveled'] = s.get('distance_traveled', 0) + 14
                        
                        # Check collision with enemy: spans head (enemy.y - 30) to feet (enemy.y + 135)
                        enemy_hitbox_y = (enemy.y - 30 <= s['y'] <= enemy.y + 135)
                        if abs(s['x'] - enemy.x) <= 45 and enemy_hitbox_y:
                            if (getattr(enemy, 'barrier_timer', 0) > 0
                                    or getattr(enemy, 'dome_timer', 0) > 0):
                                self.combat_events.append({'type': 'barrier_absorb', 'defender': enemy_idx, 'projectile': 'throw_sword'})
                                logger.info("--- THROWN SWORD ABSORBED BY TRIG DEFENSE! ---")
                            elif getattr(enemy, 'crouch_timer', 0) > 0:
                                self.combat_events.append({'type': 'evasion', 'defender': enemy_idx, 'projectile': 'throw_sword'})
                                logger.info("--- THROWN SWORD FLEW OVER DUCKED OPPONENT! ---")
                            elif hasattr(enemy, 'shield') and enemy.shield.block_timer > 0:
                                self.combat_events.append({'type': 'shield_block', 'defender': enemy_idx, 'projectile': 'throw_sword'})
                                logger.info("--- THROWN SWORD DEFLECTED BY SHIELD! ---")
                            else:
                                enemy.heart = max(0, enemy.heart - 1)
                                enemy.target_x += 30 * s['dir']
                                enemy.speed_x = 4
                                self.combat_events.append({'type': 'damage_hit', 'target': enemy_idx, 'damage': 1, 'is_heavy': False, 'projectile': 'throw_sword'})
                                logger.info(f"--- THROWN SWORD HIT! Enemy hearts: {enemy.heart} ---")
                            s['returning'] = True
                        elif s['distance_traveled'] >= 280 or s['x'] < 20 or s['x'] > 780:
                            s['returning'] = True
                    else:
                        # Boomerang Return to owner's hand
                        return_x = owner.x + (25 * owner.direction)
                        dx = return_x - s['x']
                        ret_speed = 16
                        if abs(dx) <= ret_speed:
                            s['x'] = return_x
                            owner.has_sword = True
                            remove_spell = True
                            owner_idx = 1 if owner == self.players[0] else 2
                            self.combat_events.append({'type': 'sword_catch', 'player': owner_idx})
                            logger.info("--- THROWN SWORD RETURNED TO OWNER'S HAND! ---")
                        else:
                            s['x'] += ret_speed * (1 if dx > 0 else -1)
                            
                    if s['t'] > 80:
                        owner.has_sword = True
                        remove_spell = True

                elif stype == 'sin_wave':
                    phase = (2 * math.pi * s['t']) / WAVE_DURATION_FRAMES
                    s['x'] = s['origin_x'] + (WAVE_SPEED * s['t'] * s['dir'])
                    amplitude = WAVE_AMPLITUDE * (0.3 + 0.07 * s.get('power', 1))
                    s['y'] = s['origin_y'] - amplitude * math.sin(phase)
                    enemy_hitbox_y = (enemy.y - 30 <= s['y'] <= enemy.y + 135)
                    if (not s.get('has_hit') and abs(s['x'] - enemy.x) <= 45
                            and enemy_hitbox_y):
                        s['has_hit'] = True
                        if (getattr(enemy, 'barrier_timer', 0) > 0
                                or getattr(enemy, 'dome_timer', 0) > 0):
                            self.combat_events.append({'type': 'barrier_absorb', 'defender': enemy_idx, 'projectile': 'sin_wave'})
                            logger.info("--- SIN_WAVE ABSORBED BY TRIG DEFENSE! ---")
                            remove_spell = True
                        elif getattr(enemy, 'crouch_timer', 0) > 0 and s['y'] < enemy.y + 35:
                            self.combat_events.append({'type': 'evasion', 'defender': enemy_idx, 'projectile': 'sin_wave'})
                            logger.info("--- SIN_WAVE PASSED OVER CROUCHING OPPONENT! ---")
                        elif hasattr(enemy, 'shield') and enemy.shield.block_timer > 0:
                            self.combat_events.append({'type': 'shield_block', 'defender': enemy_idx, 'projectile': 'sin_wave'})
                            logger.info("--- SIN_WAVE BLOCKED BY SHIELD! ---")
                            remove_spell = True
                        else:
                            power = s.get('power', 1)
                            dmg = _spell_damage(power)
                            enemy.heart = max(0, enemy.heart - dmg)
                            enemy.target_x += (30 + 10 * (power - 1)) * s['dir']
                            enemy.speed_x = 4
                            self.combat_events.append({'type': 'damage_hit', 'target': enemy_idx, 'damage': dmg, 'is_heavy': power >= 5, 'projectile': 'sin_wave'})
                            logger.info(f"--- SIN_WAVE POWER {power} HIT! Enemy hearts: {enemy.heart} ---")
                            remove_spell = True
                    if s['t'] >= WAVE_DURATION_FRAMES:
                        remove_spell = True

                elif stype == 'cos_wave':
                    phase = (2 * math.pi * s['t']) / WAVE_DURATION_FRAMES
                    s['x'] = s['origin_x'] + (WAVE_SPEED * s['t'] * s['dir'])
                    amplitude = WAVE_AMPLITUDE * (0.3 + 0.07 * s.get('power', 1))
                    s['y'] = s['origin_y'] - amplitude * math.cos(phase)
                    enemy_hitbox_y = (enemy.y - 30 <= s['y'] <= enemy.y + 135)
                    if (not s.get('has_hit') and abs(s['x'] - enemy.x) <= 45
                            and enemy_hitbox_y):
                        s['has_hit'] = True
                        if (getattr(enemy, 'dome_timer', 0) > 0
                                or getattr(enemy, 'barrier_timer', 0) > 0):
                            self.combat_events.append({'type': 'barrier_absorb', 'defender': enemy_idx, 'projectile': 'cos_wave'})
                            logger.info("--- COS_WAVE ABSORBED BY TRIG DEFENSE! ---")
                            remove_spell = True
                        elif hasattr(enemy, 'shield') and enemy.shield.block_timer > 0:
                            self.combat_events.append({'type': 'shield_block', 'defender': enemy_idx, 'projectile': 'cos_wave'})
                            logger.info("--- COS_WAVE BLOCKED BY SHIELD! ---")
                            remove_spell = True
                        else:
                            power = s.get('power', 1)
                            dmg = _spell_damage(power)
                            enemy.heart = max(0, enemy.heart - dmg)
                            enemy.target_x += (35 + 10 * (power - 1)) * s['dir']
                            enemy.speed_x = 4
                            self.combat_events.append({'type': 'damage_hit', 'target': enemy_idx, 'damage': dmg, 'is_heavy': power >= 5, 'projectile': 'cos_wave'})
                            logger.info(f"--- COS_WAVE POWER {power} HIT! Enemy hearts: {enemy.heart} ---")
                            remove_spell = True
                    if s['t'] >= WAVE_DURATION_FRAMES:
                        remove_spell = True

                elif stype == 'tan_spike':
                    if 'target_x' not in s:
                        s['target_x'] = enemy.x
                        s['x'] = s['target_x']
                        s['y'] = 560
                    if 10 <= s['t'] <= 45 and not s.get('has_hit'):
                        # If fusion hazard, check both players; otherwise target enemy
                        targets = self.players if s.get('is_fusion') else [enemy]
                        for tgt in targets:
                            if abs(tgt.x - s['target_x']) <= 45 and tgt.y >= 440:
                                s['has_hit'] = True
                                tgt_idx = 1 if tgt == self.players[0] else 2
                                if (hasattr(tgt, 'shield') and tgt.shield.block_timer > 0):
                                    self.combat_events.append({'type': 'shield_block', 'defender': tgt_idx, 'projectile': 'tan_spike'})
                                    logger.info("--- TAN_SPIKE BLOCKED BY SHIELD! ---")
                                elif (getattr(tgt, 'barrier_timer', 0) > 0 or getattr(tgt, 'dome_timer', 0) > 0):
                                    self.combat_events.append({'type': 'barrier_absorb', 'defender': tgt_idx, 'projectile': 'tan_spike'})
                                    logger.info("--- TAN_SPIKE BLOCKED BY BARRIER! ---")
                                else:
                                    dmg = _spell_damage(s.get('power', 1))
                                    tgt.heart = max(0, tgt.heart - dmg)
                                    tgt.jump_pixel = -12
                                    self.combat_events.append({'type': 'damage_hit', 'target': tgt_idx, 'damage': dmg, 'is_heavy': True, 'projectile': 'tan_spike'})
                                    logger.info(f"--- TAN_SPIKE PIERCED! Hearts: {tgt.heart} ---")
                    elif s['t'] > 60:
                        remove_spell = True

                elif stype == 'shockwave':
                    s['radius'] = s.get('radius', 12) + 6
                    s['x'] = s.get('x', 400)
                    s['y'] = s.get('y', 470)
                    if s['t'] > 20 or s['radius'] >= s.get('max_radius', 115):
                        remove_spell = True

                elif stype == 'cot_wall':
                    if s.get('t', 0) == 1:
                        # Position wall 70px forward in front of caster on spawn
                        s['x'] = s.get('origin_x', owner.x) + (70 * s.get('dir', 1))
                        s['y'] = 530
                    enemy_grounded = (enemy.y >= 430)
                    if abs(enemy.x - s['x']) <= 35 and enemy_grounded and not s.get('has_hit'):
                        s['has_hit'] = True
                        if (hasattr(enemy, 'shield') and enemy.shield.block_timer > 0):
                            self.combat_events.append({'type': 'shield_block', 'defender': enemy_idx, 'projectile': 'cot_wall'})
                            logger.info("--- COT_WALL BLOCKED BY SHIELD! ---")
                        elif (getattr(enemy, 'barrier_timer', 0) > 0 or getattr(enemy, 'dome_timer', 0) > 0):
                            self.combat_events.append({'type': 'barrier_absorb', 'defender': enemy_idx, 'projectile': 'cot_wall'})
                            logger.info("--- COT_WALL BLOCKED BY BARRIER! ---")
                        else:
                            power = s.get('power', 1)
                            dmg = _spell_damage(power)
                            enemy.heart = max(0, enemy.heart - dmg)
                            enemy.target_x += (45 + 10 * (power - 1)) * s['dir']
                            enemy.speed_x = 5
                            self.combat_events.append({'type': 'damage_hit', 'target': enemy_idx, 'damage': dmg, 'is_heavy': power >= 5, 'projectile': 'cot_wall'})
                            logger.info(f"--- COT_WALL POWER {power} HIT! Hearts: {enemy.heart} ---")
                    if s['t'] > 60:
                        remove_spell = True

                if not remove_spell:
                    remaining_spells.append(s)

            # Append new fusion spells (tangent spike & shockwave)
            remaining_spells.extend(fusion_spells_to_add)
            self.spells = remaining_spells
