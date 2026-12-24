// The mage's own tree. What the snowball can do grows out of what gets broken; what the mage can do comes back with
// memories, and those only come from playing well. Here is what can be learned, and what has to be done for it.
export const SKILLS = {
  wind: { name: 'Second Wind', arm: 'feet', tier: 1, text: 'Two Snow Steps in a row instead of one, and you run a little faster.' },
  wall: { name: 'Wall Run', arm: 'feet', tier: 2, text: 'Jump at a wall and keep running: along it, or straight up and over the top. <kbd>Space</kbd> leaps off.' },
  hush: { name: 'Perfect Dodge', arm: 'feet', tier: 3, text: 'Step away at the last moment and time slows for twice as long. Your next snowball hits twice as hard.' },
  scarf: { name: 'Long Scarf', arm: 'scarf', tier: 1, text: 'Hold <kbd>Space</kbd> in the air to glide on your scarf.' },
  hook: { name: 'Hook Scarf', arm: 'scarf', tier: 2, text: 'Press <kbd>R</kbd> and your scarf grabs anything you look at. It pulls you over the snow, up onto roofs and onto snowballs, and pulls enemies to you. Hold it to swing from walls and trees.' },
  dive: { name: 'Dive Bomb', arm: 'scarf', tier: 3, text: 'Press <kbd>C</kbd> in the air. Snow packs round you and you come down as the snowball. The higher you were, the harder it hits.' },
  catch: { name: 'Catch', arm: 'hands', tier: 1, text: 'Click just before a shot hits you, and you catch it. The next click throws it back, much harder.' },
  third: { name: 'Third Hand', arm: 'hands', tier: 2, text: 'A second snowball waits beside you and flies along with everything you throw.' },
  curve: { name: 'Curveball', arm: 'hands', tier: 3, text: 'Your snowballs bend towards an enemy they would have just missed.' },
  heart: { name: 'Snow Heart', arm: 'robe', tier: 1, text: 'Your warmth comes back by itself once nothing has hit you for a while.' },
  coat: { name: 'Coat of Snow', arm: 'robe', tier: 2, text: 'Snow settles on your robe. The next blow breaks the snow instead of you, and freezes whoever is close. It settles again after ten seconds, or twenty while you fight the stove.' },
  decoy: { name: 'Decoy Snowman', arm: 'robe', tier: 3, text: 'Press <kbd>X</kbd> to leave a snowman in your hat. Enemies take it for you, and when it breaks it freezes everyone around it.' },
  hop: { name: 'Ball Jump', arm: 'rider', tier: 1, text: 'On a snowball, <kbd>Space</kbd> makes it jump with you. Press it again in the air to leap off.' },
  trick: { name: 'Tricks', arm: 'rider', tier: 2, text: 'In the air on your snowball, tap <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> or <kbd>D</kbd> to flip and spin. Every trick you land makes the ball bigger and faster. Land in the middle of one and you fall off.' },
  guard: { name: 'Ball Shield', arm: 'rider', tier: 3, text: 'Snowballs circle you while you ride. When something climbs up or shoots at you, they fly out and knock it away.' },
};
const LINE = {}; for (const k in SKILLS) { const s = SKILLS[k]; s.id = k; s.cost = s.tier === 3 ? 2 : 1; (LINE[s.arm] = LINE[s.arm] || [])[s.tier - 1] = k; }
for (const k in SKILLS) { const s = SKILLS[k]; s.need = s.tier > 1 ? LINE[s.arm][s.tier - 2] : null; }
export const ARMS = { feet: 'Feet', scarf: 'Scarf', hands: 'Hands', robe: 'Robe', rider: 'Rider' };
export { LINE };

// Each of these gives one memory, once. text: what to do. past: what it brings back.
export const DEEDS = {
  fire1: { name: 'Cold Hearth', text: 'Put out your first fire.', past: 'You were six. The pond froze because you asked it to.' },
  perfect: { name: 'Not Today', text: 'Step away from a blow at the last moment.', past: 'Your teacher threw books. You learned to move.' },
  far: { name: 'From Here', text: 'Hit something sixty metres away with a big snowball.', past: 'The flagpole, from the far bank of the river. Nobody believed you.' },
  timber: { name: 'Timber', text: 'Bring down five trees with one throw.', past: 'You said sorry to the forest. It took all day.' },
  house: { name: 'Nobody Home', text: 'Make a whole house fall down.', past: 'They had it built again by spring. You paid for it.' },
  glass: { name: 'Like Glass', text: 'Shatter a frozen enemy.', past: 'First cold, then quick. The ice giants taught you that.' },
  two: { name: 'Two with One', text: 'Put out two fires within seven seconds.', past: 'Two dragons, one breath. The songs tell it wrong.' },
  roll3: { name: 'Roll Up', text: 'Roll three enemies up in one snowball.', past: 'You and your sister rolled the baker down the hill. Once.' },
  ten: { name: 'Untouched', text: 'Beat ten enemies without being hit.', past: 'They sent a hundred. You were reading.' },
  hat: { name: 'Hats Off', text: 'Knock the hat off a snowman.', past: 'Every winter one snowman wore your hat. You never found out who built it.' },
  bell: { name: 'Ring It', text: 'Ring the abbey bell with a snowball.', past: 'It rang the night the storm gave up.' },
  tower: { name: 'Up Here', text: 'Stand on top of the tower.', past: 'From here you used to count the lit windows.' },
  fall: { name: 'Soft Landing', text: 'Fall fifteen metres and stay on your feet.', past: 'You once stepped off a cloud to fetch your scarf.' },
  fast: { name: 'Sharp Edges', text: 'Skate at sixty kilometres an hour.', past: 'The river to school was always frozen. You saw to that.' },
  leap: { name: 'Long Jump', text: 'Jump twelve metres off your skates.', past: 'Seven ships in a row, frozen in. You cleared them all.' },
  minute: { name: 'Staying On', text: 'Stay on a snowball for a whole minute.', past: 'Down from the pass in one go, with your coat flying.' },
  big: { name: 'Big Enough', text: 'Roll a snowball five metres across.', past: 'The biggest one took all night and the whole village.' },
  through: { name: 'The Door Was Open', text: 'Ride a snowball through a wall.', past: 'You meant to stop in front of the inn.' },
  back: { name: 'Return to Sender', text: 'Catch a shot and hit an enemy with it.', past: 'He threw a piece of the sun at you. You threw it back.' },
  show: { name: 'Showing Off', text: 'Land three tricks in one jump.', past: 'The children held up numbers. You always got a ten.' },
  swing: { name: 'Over the Roofs', text: 'Swing on your scarf for thirty metres.', past: 'You were never late. You were never on the road, either.' },
  fooled: { name: 'Wrong Mage', text: 'Freeze three enemies with one decoy.', past: 'Three kings have knelt to a snowman. You did not correct them.' },
  half: { name: 'Two Left', text: 'Put out three of the five fires.', past: 'Now you know his face again. He was taller.' },
  boss: { name: 'Old Friend', text: 'Beat Old Cinderbelly.', past: 'You lit that stove yourself, in your first winter. For warmth.' },
};
for (const k in DEEDS) DEEDS[k].id = k;

export class Memories {
  constructor(game) { this.g = game; this.know = new Set(); this.done = new Set(); this.points = 0; }

  has(id) { return this.know.has(id); }
  can(id) { const s = SKILLS[id]; return !this.know.has(id) && (!s.need || this.know.has(s.need)); }
  pay(id) { return this.can(id) && this.points >= SKILLS[id].cost; }
  forget() { this.know.clear(); this.done.clear(); this.points = 0; }
  all() { for (const k in SKILLS) this.know.add(k); this.tell(); }

  learn(id) { if (!this.pay(id)) return false; this.points -= SKILLS[id].cost; this.know.add(id); this.tell(); this.g.story.soon(); this.g.sound.play('unlock', { v: 0.85, rate: 1.06, clear: true }); return true; }

  // What the simulation has to know about it.
  tell() {
    const k = (id) => (this.know.has(id) ? 1 : 0), up = { dashes: k('wind') ? 2 : 1, speed: k('wind') ? 1.08 : 1, glide: k('scarf'), heal: k('heart') ? 4 : 0 };
    for (const id of ['wall', 'hook', 'dive', 'catch', 'curve', 'coat', 'decoy', 'hop', 'trick', 'guard']) up[id] = k(id);
    this.g.physics.send({ t: 'up', up });
  }

  // Something worth remembering has just been done.
  deed(id) {
    const g = this.g, m = g.story.mode; if (this.done.has(id) || (m !== 'long' && m !== 'boss')) return false;
    this.done.add(id); this.points++; g.sound.play('memory', { v: 0.8, clear: true }); g.ui.memory(DEEDS[id]); return true;
  }

  save() { return { know: [...this.know], done: [...this.done], points: this.points }; }
  // old: what the snowflake knew when these three still grew on it.
  load(w, old = []) {
    this.forget(); for (const id of w?.know || []) if (SKILLS[id]) this.know.add(id); for (const id of w?.done || []) if (DEEDS[id]) this.done.add(id);
    this.points = w?.points || 0; for (const id of old) if (SKILLS[id]) this.know.add(id); this.tell();
  }
}
