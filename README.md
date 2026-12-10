# Physique AI: body analysis, fat-loss and muscle-gain planner

A free, private web app that analyses your body composition, picks the best
route to lose fat or build muscle (and the quickest sensible one), and predicts
your body weight and body fat week by week. It also gives you calories,
macros, meal plans, a training programme and a progress tracker that learns
your real metabolism from your weigh-ins.

New users answer **10 quick questions**, one per screen with big tap targets,
and get their full plan. A detailed form is still available for editing.

Data is saved in the browser. With **Sign in with Google** it is also saved to
the user's own Google account (a private app folder in their Google Drive), so
it follows them to any device. There is still no server or database to run;
see [docs/GOOGLE_SETUP.md](docs/GOOGLE_SETUP.md) to turn it on. The app works
on phones and desktops, in metric or imperial units, and in light or dark mode.

## What it does

| Tab | What you get |
|---|---|
| **1 · You** | A 10-step quick quiz (sex, age, height and weight, body shape or tape measurements, activity, lifting experience, training days and equipment, goal, pace, food preferences), or the full form. |
| **2 · Analysis** | Body fat %, lean and fat mass, BMI, FFMI (muscle index), resting metabolism, maintenance calories, waist-to-height risk, natural muscle potential, health flags, and a recommended approach (cut, lean bulk, recomp or maintain) with the reasoning. |
| **3 · Plan & forecast** | A day-by-day simulation of your weight, body fat, fat mass and lean mass over the next year, with phases (fat loss, diet breaks, reverse, lean bulk, mini-cut), predicted finish date, milestones, and a Steady / Balanced / Fastest comparison showing time to goal vs muscle kept. Also a "what if" slider for any calorie intake. |
| **4 · Food** | Calories, protein, carbs, fat, fibre and water. A 7-day meal plan with portions solved to hit your macros, for omnivore, pescatarian, vegetarian or vegan diets with allergen exclusions. Includes a shopping list, the best foods for your goal, and the calorie schedule for each phase. |
| **5 · Training** | A split for 1–6 days a week (full gym, dumbbells at home, or bodyweight), sets, reps, rest and effort, how to progress, deloads, cardio and step targets. |
| **6 · Tracker** | Log weight (plus optional calories and waist). Shows your smoothed trend, real rate of change, and real maintenance calories estimated from your data, then tells you exactly how much to adjust calories. Exports and imports CSV/JSON. |
| **7 · Ask the coach** | Offline Q&A on protein, plateaus, belly fat, supplements, alcohol, cardio, timelines and more, answered with your own numbers. |

## The science behind it

- **Body fat:** the US Navy circumference equations (Hodgdon & Beckett), with a BMI-based estimate (Deurenberg 1991) as the fallback.
- **Metabolism:** Mifflin-St Jeor blended with Katch-McArdle when lean mass is known, multiplied by an activity factor.
- **Forecast:** a dynamic energy-balance model in the style of Hall (2008/2011):
  - Calorie burn falls as tissue is lost, and adaptive thermogenesis is included.
  - Fat vs lean partitioning in a deficit follows Forbes' curve, and resistance training plus high protein protect most of the lean mass.
  - Muscle gain is capped at a realistic rate set by training age, sex, age and distance from your natural ceiling (FFMI ≈ 25 for men, ≈ 21.5 for women).
  - Beginners can recompose (gain muscle while losing fat).
  - A glycogen/water term explains the quick week-1 drop.
  - The fastest deficit is limited by the maximum rate fat stores can supply energy (Alpert 2005) and by minimum safe intakes.
- **Rates:** fat loss runs at 0.4–1.25% of body weight a week depending on body fat and pace. Bulking follows Aragon's monthly gain guidelines by experience.
- **Adaptive maintenance:** intake minus trend-weight change × energy density, blended with the formula according to how much data you have logged.

These are estimates, not medical advice. See the in-app disclaimer.

## Run it

No build step and no dependencies. Serve the folder with any static server:

```bash
npm start
```

Then open http://localhost:8080. (It also deploys as-is to GitHub Pages, Netlify and similar hosts.)

## Tests

```bash
npm test
```

The tests (Node 18+, `node:test`) cover the formulas, simulator energy balance, pace ordering, safety floors, macros, meal-plan accuracy and diet restrictions, training plans, the tracker's adaptive maintenance, and the coach.

## Project layout

```
index.html            app shell and profile form
css/styles.css        styles (light/dark, mobile, print)
js/app.js             UI controller for all tabs
js/config.js          site settings (Google client ID)
js/cloud.js           Google sign-in and Drive app-data sync (merge logic is unit-tested)
js/ui/wizard.js       quick-start questionnaire
docs/GOOGLE_SETUP.md  how to turn on Google sign-in
js/ui/                DOM helper and SVG chart component
js/engine/            pure calculation engine (no DOM)
  bodycomp.js         body-fat, BMR/TDEE, FFMI, health flags
  simulate.js         day-by-day body-composition simulator
  strategy.js         goal choice, phases, pace comparison, what-if, milestones
  nutrition.js        macro targets, meal split, food guidance
  foods.js            food database (USDA-based) with diet/allergen tags
  mealplan.js         meal-plan generator and portion solver
  training.js         training-plan generator
  tracker.js          trend weight and adaptive maintenance
  coach.js            offline Q&A
tests/                unit tests for the engine
```
