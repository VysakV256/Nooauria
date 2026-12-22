# Auditory Expanse

Nooauria's Spotify discovery and independent psychoacoustic audio applet.
Open it from the existing habitat's control dock or visit `/spotify/` on a deployed Nooauria website.

## Spotify

- Paste a Spotify playlist, album, or track URL/URI to load the official embed.
- Chat searches for a playlist using a locally parsed natural-language query. Without API authorization it offers a Spotify search URL; with authorization it issues live Spotify Web API playlist searches and can retrieve the first 20 of the connected user's playlists.
- This is a search-based conversational UI, not an LLM. Results are not fabricated. Bookmarking is session-scoped.
- For live search, create a Spotify app in the developer dashboard, register the exact HTTPS redirect URI displayed under Connect Spotify, and enter its public client ID. No client secret is needed. The app uses authorization code + PKCE, state validation, and session-only access/refresh tokens. Sign-in requires Spotify developer access for the relevant account/tier. Disconnect clears local tokens.
- Spotify playback is embedded without modification. The applet never captures or analyzes Spotify audio. Switching modes unloads the player or stops local audio. See Spotify's developer policy and terms.

## Psychoacoustic lab

Load an original locally synthesized demo or choose an authorized audio file (up to 100 MB).
Play/pause/stop and loop it. The AudioWorklet performs real-time fragment repetition and bit/sample reduction. A Web Audio graph handles low-pass filtering, amplitude modulation, stereo movement, echo, output gain, compression, and the independent waveform.
No file is uploaded. An HTTPS-capable browser with Web Audio and AudioWorklet is required.
Start at a comfortable quiet listening level; this is an artistic audio experiment, not a therapy.

## Testing and hosting

From the repository root:
```sh
node --test tests/audio-playback.test.cjs tests/spotify-applet.test.cjs
firebase deploy --only hosting
```

The existing Firebase Hosting public directory is `app/src/main/assets/web`, so no hosting configuration change is needed. Firebase deployment requires an authorized Firebase CLI. Add the deployed applet's redirect URI to the Spotify dashboard before enabling live searches.
