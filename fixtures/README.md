# Development fixtures

Synthetic data written for local development and tests. **This is not the assignment dataset**, and nothing
measured against it says anything about the real one. Every id starts with `dev-`.

It deliberately contains awkward cases: a closed restaurant, a restaurant whose description tries to give the
AI instructions, dishes with missing or unrecognised allergen data, a dish with no diet label, and a "veg"
dish that declares egg. Restaurants are JSON and dishes are CSV so both importer paths are exercised.
