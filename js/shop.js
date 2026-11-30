// Shop: resets every 10 hours (device clock).
// - 3 free mystery deals; you only see their rarity until you tap one.
// - 3 VIP deals with better odds, unlocked with coins for the current shop only.
// - Tapping (revealing) a deal always gives a few coins (4-56, more for rarer deals),
//   then shows the offer: potions for coins. Better deals sell better potions for more.
// Deals are rolled when the shop resets and saved, so reloading can't re-roll them.
// No DOM code here.

const SHOP_PERIOD = 10 * 60 * 60 * 1000;   // 10 hours
const SHOP_VIP_PRICE = 20000;

const DEAL_RARITIES = ['rare', 'epic', 'legendary', 'mythic'];

// Odds (in %) of each deal rarity
const DEAL_ODDS = {
  free: { rare: 76, epic: 19.5, legendary: 4, mythic: 0.5 },
  vip:  { rare: 0,  epic: 45,   legendary: 37, mythic: 18 }
};

// Coins you get just for revealing a deal [min, max]
const DEAL_COINS = { rare: [4, 10], epic: [8, 20], legendary: [15, 35], mythic: [30, 56] };

// Full price of one potion in coins (deals sell them at a discount)
const POTION_PRICES = {
  luck1: 800, luck2: 2000, luck3: 5000, luck4: 12000,
  speed1: 600, speed2: 1500, speed3: 4000,
  godly: 150000, fortune: 450000, miracle: 1200000
};

// What each deal rarity can offer: [potionId, [min qty, max qty], weight]
const DEAL_OFFERS = {
  rare:      [['luck1', [2, 4], 4], ['speed1', [2, 4], 3], ['luck2', [1, 2], 2]],
  epic:      [['luck2', [3, 5], 4], ['speed2', [3, 5], 3], ['luck3', [1, 2], 2]],
  legendary: [['luck3', [3, 5], 4], ['luck4', [1, 3], 3], ['speed3', [2, 4], 3], ['godly', [1, 1], 1]],
  mythic:    [['godly', [1, 2], 6], ['fortune', [1, 1], 3], ['luck4', [8, 12], 3]]
};

const DEAL_DISCOUNT = [5, 40]; // % off, in steps of 5

const Shop = (() => {
  const randInt = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

  function pickWeighted(entries) {
    const total = entries.reduce((s, e) => s + e[1], 0);
    let x = Math.random() * total;
    for (const e of entries) {
      x -= e[1];
      if (x <= 0) return e[0];
    }
    return entries[entries.length - 1][0];
  }

  // Rounds prices to tidy numbers
  function nice(n) {
    const step = n >= 100000 ? 1000 : n >= 10000 ? 100 : 10;
    return Math.max(step, Math.round(n / step) * step);
  }

  function cycle(now = Date.now()) {
    return Math.floor(now / SHOP_PERIOD);
  }

  function resetsIn(now = Date.now()) {
    return (cycle(now) + 1) * SHOP_PERIOD - now;
  }

  function makeDeal(kind, forcedRarity) {
    const rarity = forcedRarity || pickWeighted(Object.entries(DEAL_ODDS[kind]));
    const offer = DEAL_OFFERS[rarity][pickWeighted(DEAL_OFFERS[rarity].map((o, i) => [i, o[2]]))];
    const qty = randInt(offer[1][0], offer[1][1]);
    const discount = randInt(DEAL_DISCOUNT[0] / 5, DEAL_DISCOUNT[1] / 5) * 5;
    return {
      rarity,
      coins: randInt(DEAL_COINS[rarity][0], DEAL_COINS[rarity][1]),
      potion: offer[0],
      qty,
      discount,
      fullPrice: POTION_PRICES[offer[0]] * qty,
      price: nice(POTION_PRICES[offer[0]] * qty * (1 - discount / 100)),
      revealed: false,
      bought: false
    };
  }

  function fresh(d, forcedRarity) {
    d.shop = {
      cycle: cycle(),
      free: [0, 1, 2].map(() => makeDeal('free', forcedRarity)),
      vip: [0, 1, 2].map(() => makeDeal('vip', forcedRarity)),
      vipUnlocked: false
    };
    return d.shop;
  }

  // Current shop for this account; rolls a new one when 10 hours have passed
  function state(d) {
    if (!d.shop || d.shop.cycle !== cycle()) fresh(d);
    return d.shop;
  }

  // Reveal a deal: gives its coins once. kind = 'free' | 'vip'
  function reveal(d, kind, i) {
    const s = state(d);
    const deal = s[kind][i];
    if (!deal || deal.revealed || (kind === 'vip' && !s.vipUnlocked)) return null;
    deal.revealed = true;
    d.coins = (d.coins || 0) + deal.coins;
    return deal;
  }

  function buy(d, kind, i) {
    const deal = state(d)[kind][i];
    if (!deal || !deal.revealed || deal.bought || (d.coins || 0) < deal.price) return false;
    d.coins -= deal.price;
    Potions.give(d, deal.potion, deal.qty);
    deal.bought = true;
    return true;
  }

  // free = true is used by the test panel
  function unlockVip(d, free = false) {
    const s = state(d);
    if (s.vipUnlocked) return false;
    if (!free) {
      if ((d.coins || 0) < SHOP_VIP_PRICE) return false;
      d.coins -= SHOP_VIP_PRICE;
    }
    s.vipUnlocked = true;
    return true;
  }

  function hasUnrevealed(d) {
    const s = state(d);
    return s.free.some(x => !x.revealed) || (s.vipUnlocked && s.vip.some(x => !x.revealed));
  }

  return { cycle, resetsIn, state, fresh, reveal, buy, unlockVip, hasUnrevealed, makeDeal };
})();
