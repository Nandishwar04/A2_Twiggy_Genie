import photos from "./food-photos.json";

/**
 * Which picture goes with a dish. Pictures are presentation only: they come from the dish's name and must never say anything about its
 * diet, allergens or ingredients. Those come from the API's own fields.
 */
export interface Food { slug: string; name: string; /** The start of its image prompt. Naming the dish matters: described only, a masala dosa came back as a potato wrap. */ subject: string }

const f = (name: string, subject: string): Food => ({ slug: slugOf(name), name, subject });
function slugOf(name: string) { return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

/** The 46 dishes that the dataset's 3,000 rows are variants of. */
export const FOODS: readonly Food[] = [
  f("Aloo Paratha", "Authentic Indian Aloo Paratha: two round golden-brown pan-fried potato-stuffed flatbreads stacked flat, with a pat of butter on top, a small bowl of yoghurt and a little pickle."),
  f("Bhel Puri", "Authentic Indian Bhel Puri: a heap of puffed rice tossed with chopped onion, tomato, tamarind chutney and coriander, topped with fine yellow sev noodles, in a ceramic bowl."),
  f("Butter Chicken", "Authentic Indian Butter Chicken: tender pieces of chicken in a glossy orange tomato and cream curry with a thin swirl of cream, in a ceramic bowl."),
  f("Chettinad Chicken", "Authentic Indian Chettinad Chicken: pieces of chicken in a thick dark brown roasted-spice gravy with fried curry leaves, in a ceramic bowl."),
  f("Chicken Kathi Roll", "Authentic Indian Chicken Kathi Roll: a flaky layered paratha rolled around spiced grilled chicken pieces and sliced onion, cut in half to show the filling, on a ceramic plate."),
  f("Chilli Paneer", "Authentic Indian Chilli Paneer: fried paneer cubes with chunks of green pepper and onion in a glossy dark red-brown chilli soy glaze, sprinkled with spring onion, on a ceramic plate."),
  f("Chocolate Brownie", "Chocolate Brownie: one thick, fudgy square chocolate brownie with a shiny crackled top, on a ceramic plate."),
  f("Chole Bhature", "Authentic Indian Chole Bhature: a bowl of dark spiced chickpea curry beside two large, round, puffed golden deep-fried breads, with sliced red onion, on a ceramic plate."),
  f("Crab Masala", "Authentic Indian Crab Masala: cooked crab claws and pieces in shell coated in a thick red-brown coastal masala with curry leaves, in a ceramic bowl."),
  f("Dabeli", "Authentic Indian Dabeli street food: two small square soft buns toasted in butter, sliced and stuffed with dark red spiced mashed potato, topped with pomegranate seeds, roasted peanuts and fine yellow sev, on a ceramic plate."),
  f("Dal Makhani", "Authentic Indian Dal Makhani: thick, creamy, slow-cooked dark brown whole black lentils with a swirl of cream and a small pat of butter, in a ceramic bowl."),
  f("Egg Biryani", "Authentic Indian Egg Biryani: long-grain saffron and white basmati rice with halved hard-boiled eggs, crisp fried onions and mint leaves, in a ceramic bowl."),
  f("Egg Fried Rice", "Indo-Chinese Egg Fried Rice: wok-fried rice with scrambled egg, diced carrot, green beans and spring onion, in a ceramic bowl."),
  f("Fish Fry", "Authentic Indian Fish Fry: crisp fried fish pieces coated in red spice masala, with lemon wedges and sliced onion rings, on a ceramic plate."),
  f("Fruit Custard", "Authentic Indian Fruit Custard: chilled pale yellow pouring custard with diced mango, apple, grapes and pomegranate seeds mixed in, in a glass dessert bowl."),
  f("Grilled Chicken Bowl", "Grilled Chicken Bowl: sliced char-grilled chicken breast over cooked grains with cucumber, cherry tomato and salad greens, in a ceramic bowl."),
  f("Gulab Jamun", "Authentic Indian Gulab Jamun: smooth round deep-brown fried milk dumplings sitting in clear sugar syrup, in a shallow ceramic bowl."),
  f("Hyderabadi Chicken Biryani", "Authentic Hyderabadi Chicken Biryani: layered saffron and white basmati rice with bone-in spiced chicken pieces, crisp fried onions and mint leaves, in a wide ceramic bowl, with a small bowl of raita."),
  f("Idli Sambar", "Authentic Indian Idli Sambar, South Indian breakfast: three soft white round steamed rice cakes on a ceramic plate, with a small bowl of orange lentil sambar and a small bowl of white coconut chutney."),
  f("Jeera Rice", "Authentic Indian Jeera Rice: plain fluffy white basmati rice flecked with brown cumin seeds and a little chopped coriander, in a ceramic bowl."),
  f("Kadai Paneer", "Authentic Indian Kadai Paneer: paneer pieces with chunky green and red peppers and onion in a thick, coarse-ground tomato masala, served in a small black iron kadai wok."),
  f("Kung Pao Chicken", "Kung Pao Chicken: diced chicken with dried red chillies, roasted peanuts and spring onion in a glossy brown sauce, on a ceramic plate."),
  f("Lemon Rice", "Authentic South Indian Lemon Rice: bright yellow turmeric rice with black mustard seeds, curry leaves, roasted peanuts and a dried red chilli, in a ceramic bowl."),
  f("Masala Dosa", "Authentic Indian Masala Dosa, South Indian restaurant style: one very long, thin, crisp, golden-brown fermented rice crepe rolled into a cylinder, wider than the plate, spiced yellow mashed potato just visible at one end, with small steel bowls of white coconut chutney and orange sambar beside it, nothing on top of the dosa."),
  f("Medu Vada", "Authentic South Indian Medu Vada: crisp golden-brown ring-shaped fried lentil fritters with a hole in the middle, like small savoury doughnuts, with small bowls of white coconut chutney and orange sambar, on a ceramic plate."),
  f("Millet Khichdi", "Authentic Indian Millet Khichdi: soft, thick yellow porridge of millet and lentils with diced carrot and peas, topped with a cumin and ghee tempering, in a ceramic bowl."),
  f("Mutton Biryani", "Authentic Indian Mutton Biryani: saffron basmati rice layered with bone-in mutton, crisp fried onions, mint and coriander, in a ceramic bowl."),
  f("Mysore Masala Dosa", "Authentic South Indian Mysore Masala Dosa: a crisp golden-brown rice crepe folded into a triangle, its inside spread with red garlic chutney, with yellow spiced potato filling showing at the open edge, and a small steel bowl of white coconut chutney beside it."),
  f("Paneer Biryani", "Authentic Indian Paneer Biryani: long-grain saffron and white basmati rice with golden fried paneer cubes, crisp fried onions and mint leaves, in a ceramic bowl."),
  f("Paneer Butter Masala", "Authentic Indian Paneer Butter Masala: cubes of white paneer in a smooth, glossy orange tomato and butter gravy with a swirl of cream, in a ceramic bowl."),
  f("Paneer Tikka Salad", "Indian Paneer Tikka Salad: char-grilled spiced paneer cubes over crisp green lettuce with cucumber, tomato and sliced red onion, in a ceramic bowl."),
  f("Pani Puri", "Authentic Indian Pani Puri street food: round crisp hollow golden puris, each cracked open on top and filled with spiced potato and chickpeas, on a ceramic plate, with a small bowl of green mint water."),
  f("Pav Bhaji", "Authentic Mumbai Pav Bhaji: thick red-orange mashed spiced vegetable curry with a melting pat of butter, beside two soft square buns toasted in butter, chopped onion and a lemon wedge, on a ceramic plate."),
  f("Peanut Chikki", "Authentic Indian Peanut Chikki: flat square pieces of amber jaggery brittle densely packed with roasted peanuts, stacked on a ceramic plate."),
  f("Prawn Curry", "Authentic Indian Prawn Curry: whole peeled prawns in a golden-orange coconut curry with curry leaves, in a ceramic bowl."),
  f("Quinoa Salad", "Quinoa Salad: fluffy cooked quinoa tossed with diced cucumber, tomato, fresh herbs and pomegranate seeds, in a ceramic bowl."),
  f("Rasmalai", "Authentic Indian Rasmalai: flat round soft pale yellow paneer discs soaking in thin saffron milk, topped with slivered pistachio and saffron strands, in a shallow ceramic bowl."),
  f("Rava Upma", "Authentic South Indian Rava Upma: a soft mound of savoury cream-coloured semolina with mustard seeds, curry leaves, diced carrot and green peas, on a ceramic plate."),
  f("Rogan Josh", "Authentic Kashmiri Rogan Josh: tender lamb pieces in a deep red, glossy, oily Kashmiri chilli gravy, in a ceramic bowl."),
  f("Schezwan Fried Rice", "Indo-Chinese Schezwan Fried Rice: red-orange chilli wok-fried rice with finely diced carrot, beans, pepper and spring onion, no egg and no meat, in a ceramic bowl."),
  f("Sprouts Chaat", "Authentic Indian Sprouts Chaat: sprouted green moong beans with chopped onion, tomato, coriander, pomegranate seeds and a lemon wedge, in a ceramic bowl."),
  f("Vada Pav", "Authentic Mumbai Vada Pav: a round golden deep-fried spiced potato fritter inside a soft split white bun with dry red garlic chutney, and a fried green chilli beside it, on a ceramic plate."),
  f("Veg Dum Biryani", "Authentic Indian Veg Dum Biryani: long-grain saffron and white basmati rice layered with carrot, green beans, peas and cauliflower, crisp fried onions and mint leaves, no meat, in a ceramic bowl."),
  f("Veg Hakka Noodles", "Indo-Chinese Veg Hakka Noodles: thin stir-fried noodles with shredded cabbage, carrot, green and red peppers and spring onion, no egg and no meat, in a ceramic bowl."),
  f("Veg Manchurian", "Indo-Chinese Veg Manchurian: round fried vegetable dumplings with flecks of cabbage and carrot in a glossy dark soy gravy, sprinkled with spring onion, in a ceramic bowl."),
  f("Veg Thali (Coastal)", "Authentic coastal Indian Veg Thali: a round steel platter with white rice in the middle and small steel bowls of coconut vegetable curry, yellow lentils, a green vegetable stir-fry, pickle and a sweet, with a folded flatbread, no meat and no fish."),
];
const byName = new Map(FOODS.map((x) => [x.name.toLowerCase(), x]));
const ready = new Set<string>(photos);

const VARIANT = /\s*\((Regular|Large|Special|Combo)\)$/i;
/** "Veg Thali (Coastal) (Large)" is the "Veg Thali (Coastal)" in Large. */
export function splitDish(name: string): { base: string; variant: string | null } {
  const m = VARIANT.exec(name);
  return m ? { base: name.slice(0, m.index), variant: m[1]! } : { base: name, variant: null };
}
/** The photograph of this dish, if there is one. */
export function photoOf(name: string): string | null {
  const food = byName.get(splitDish(name).base.toLowerCase());
  return food && ready.has(food.slug) ? `/food/${food.slug}.webp` : null;
}

const SHAPES = [
  ["thali", /thali|platter|meals/i], ["noodles", /noodle|pad thai|pasta/i], ["rice", /rice|biryani|khichdi|pulao|bath|upma/i], ["dosa", /dosa|paratha|roti|naan|phulka|pesarattu/i],
  ["bun", /pav|dabeli|sandwich|bun|roll|burger/i], ["sweet", /jamun|rasmalai|brownie|custard|chikki|kheer|meetha/i], ["drink", /coffee|chai|shake|lassi/i], ["salad", /salad|bowl|chaat|puri/i],
  ["bites", /vada|idli|fry|tikka|65|manchurian|tandoori/i],
] as const;
export type Shape = (typeof SHAPES)[number][0] | "curry";
/** Which drawing stands in while there is no photograph. */
export const shapeOf = (name: string): Shape => SHAPES.find(([, re]) => re.test(name))?.[0] ?? "curry";
