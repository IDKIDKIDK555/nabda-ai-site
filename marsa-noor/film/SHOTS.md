# Marsa Noor — shot list for the flight

The page scrubs one film, `flight.mp4`: seven 8-second shots chained into one continuous forward take (no cuts, no camera reversals).
Overlay timing in `../app.js` assumes the seven shots are of equal length, in this order.

## Pipeline (Higgsfield)

- Still: `gpt_image_2`, 16:9, 2k, high quality. Prompt = PREAMBLE + Shot 0.
- Video: `seedance_2_0`, `--mode std --resolution 1080p --aspect_ratio 16:9 --duration 8`, no audio.
- Shot 1 starts from the still. Every later shot's `--start-image` is the **actual last frame of the previous rendered shot**:
  `ffmpeg -sseof -0.1 -i shot_N.mp4 -frames:v 1 -q:v 2 shot_N_last.png`
- No `--end-image` on any shot (it forces the camera to pull back and reverses motion at the seam).
- Check each shot's last frame before rendering the next: it must look like a frame from a slow, steady forward glide. Re-render if not.
- Quote: 96 credits per shot → ~672 for seven, ~770 with re-render headroom.

## Encode

```bash
printf "file 'shot_%d.mp4'\n" 1 2 3 4 5 6 7 > list.txt
ffmpeg -f concat -safe 0 -i list.txt -an -vf "unsharp=5:5:0.6:5:5:0.0" \
  -c:v libx264 -preset slow -crf 21 -pix_fmt yuv420p -g 8 -keyint_min 8 -sc_threshold 0 -movflags +faststart flight.mp4
ffmpeg -i flight.mp4 -an -vf "scale=960:-2" -c:v libx264 -preset slow -crf 24 -pix_fmt yuv420p \
  -g 4 -keyint_min 4 -sc_threshold 0 -movflags +faststart flight-m.mp4
ffmpeg -i flight.mp4 -frames:v 1 -q:v 3 -vf "scale=1600:-2" poster.jpg
```

Put `flight.mp4`, `flight-m.mp4` and `poster.jpg` in this folder.

## PREAMBLE (identical on every prompt)

Photorealistic cinematic real-estate film, shot on a large-format cinema camera, 35mm lens, natural colour, early sunrise light with low golden sun and soft coastal haze, long gentle shadows. Contemporary Gulf coastal architecture: two-storey white rendered villas with flat roofs, thin overhanging slabs, warm oak cladding and large dark glazing; date palms; pale limestone paving; calm turquoise lagoon. Empty, unoccupied, no people, no cars moving, no text, no logos, no watermark.

## Shot 0 — still (start of the film)

High aerial drone photograph at sunrise over a new waterfront villa community on a lagoon in Ras Al Khaimah. Three straight palm-lined lanes of modern white villas run toward the water; the plots on the eastern lane back directly onto the lagoon, each with a private pool. Low golden sun just above the sea on the right, light mist over the water, rugged Hajar mountains faint in the far background on the left. Wide, calm, premium.

## Shot 1 — aerial descent

Single continuous camera move, no cuts. The drone glides slowly forward and descends over the villa community, drifting across the first two lanes toward the third lane that runs along the lagoon. The sun flares softly on the water. The camera settles into a slow, steady forward drift toward the head of that palm-lined lane.

## Shot 2 — down the lane

Single continuous camera move, no cuts. Continue the same slow forward drift and descend smoothly to eye level at the head of the lane. Glide down the middle of a quiet palm-lined lane between modern white villas, palm shadows sliding across the pale road. Midway the camera eases toward the right side and slows in front of a two-storey white villa with an oak-clad upper facade and a tall pivot front door. It ends in a slow, steady forward drift toward the villa's gate.

## Shot 3 — arrival, through the front door

Single continuous camera move, no cuts. Steadicam continuing the same slow forward drift, through the open gate in a low white boundary wall, along a limestone stepping-stone path between olive trees and low planting, toward a 3.6-metre oak pivot door. The door swings slowly open inward and the camera glides through into the cool interior. It ends in a slow, steady forward drift into the entry hall.

## Shot 4 — entry hall

Single continuous camera move, no cuts. Continue the slow forward drift into a double-height entry hall with warm white plaster walls and a pale travertine floor. A large sculptural chandelier of hundreds of hand-blown glass petals hangs in the void; floating oak stairs rise along the left wall. The camera cranes gently upward toward the chandelier, then lowers and continues forward toward the open living room. It ends in a slow, steady forward drift.

## Shot 5 — living and kitchen

Single continuous camera move, no cuts. Continue the slow forward drift into a long open living room with a low rust-coloured boucle sofa, a travertine coffee table and a warm oak ceiling. A full wall of floor-to-ceiling sliding glass looks over the lagoon at sunrise. The camera glides past the sofa, drifts left past a white marble kitchen island with three bar stools and pendant lights, then turns back toward the glass wall as one sliding panel is open. It ends in a slow, steady forward drift toward the open glass.

## Shot 6 — terrace and pool

Single continuous camera move, no cuts. Continue the slow forward drift out through the open sliding glass onto a limestone terrace, past white sun loungers, along a long infinity-edge pool whose water meets the lagoon. The low sun glitters on the water ahead; a white motor yacht rests far out on the lagoon. It ends in a slow, steady forward drift over the pool's edge toward the lagoon.

## Shot 7 — the reveal

Single continuous camera move, no cuts. Continue forward over the edge of the pool and out over the lagoon, then rise gently and arc smoothly around to look back at the whole villa from above the water: white volumes and oak cladding glowing in the golden sunrise, the infinity pool, palms, the other villas along the shore behind. The camera settles almost still on this final view.
