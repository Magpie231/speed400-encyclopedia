# Real-recording override slot

Any audio file dropped here replaces the synthesised sound with the same file name
(without extension) in `../`. No code changes: the loader picks it up at the next build
or dev-server reload.

Accepted: `.ogg`, `.opus`, `.wav`, `.flac`, `.mp3`, `.m4a`.

| File name (any accepted extension) | Notes for a recording |
|---|---|
| `tr400_idle_loop` | Seamless loop at idle. Trim on whole firing cycles. |
| `tr400_rev_blip` | One-shot. Starts and ends at idle; the idle loop is ducked while it plays. |
| `ignition_key_on` | One-shot: key, relay, fuel-pump prime. |
| `susp_fork_damping` | Seamless loop of steady damper hiss; level and tone are driven by suspension speed. |
| `drivetrain_xring_spin` | Seamless loop at the viewer's full spin: rear tyre at 0.85 m/s, about 19 chain links a second. It is played at the gear's fraction of that speed, so any other recorded speed drifts against the picture. |
| `ui_hover`, `ui_select`, `ui_explode_detent`, `ui_focus_sweep` | Short one-shots. |
| `studio_room_ir` | Stereo impulse response for the room, without the direct sound. |

Level-match to the synthesised set (about -16 LUFS for the sustained sounds) or the mix
balance will shift. `scripts/audio/verify_audio.py` only checks the synthesised files.
