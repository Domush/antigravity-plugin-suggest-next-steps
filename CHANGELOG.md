# Changelog

All notable changes to the **Next Steps Suggester** plugin will be documented in this file.

## [1.2.8] - 2026-12-28

### Improved
- **Direct Questions Always Get Prompt Cards:** Ensures explicit questions and invitations for input are always paired with clickable prompt cards—including after background worker coordination and while background tasks are still running—while keeping quiet status updates uninterrupted.
- **More Accurate Invitation Detection:** Recognizes confirmation requests, `"choose what..."` / `"ready to wrap up..."` prompts, and `"let me know..."` messages containing version numbers or filenames, while ignoring neutral status lines such as `"presenting next steps."`.

## [1.2.7] - 2026-12-28

### Improved
- **Continuous Multi-Step Turn Protection:** Keeps interactive prompt protection active across every follow-up step within a multi-round conversation turn while still limiting retries to a single safeguard pass per reply.
- **Sharper Prompt & Pause Filtering:** Catches additional prose invitations (such as `"let me know..."` variants and `"confirm how you'd like to proceed"`), recognizes `"pause after..."` and `"pause once..."` instructions with surrounding context, and avoids mistaking parenthetical notes inside active action choices for pause requests.

## [1.2.6] - 2026-12-27

### Improved
- **Smarter Wrap-Up & End-Here Detection:** Recognizes compound and standalone closing choices such as `"end here"`, `"wrap up"`, `"close out"`, `"conclude"`, `"leave as-is"`, `"no further action needed"`, and colon-separated wrap-up selections so completed sessions end cleanly with zero extra prompt cards.
- **More Accurate Action Guarding:** Distinguishes genuine pauses and wrap-ups from action instructions such as `"wait a moment and inspect..."`, `"pause here to fix..."`, or `"leave X as-is and review Y"` so follow-up prompt cards stay active when work is still underway.
- **Multi-Select-First Follow-Up Cards:** Guides the assistant to default to checkboxes whenever two or more follow-up steps can be combined, presenting each step as its own option so you can mix and match actions without typing a custom reply.

## [1.2.5] - 2026-12-26

### Fixed
- **Respectful Pause, Wait, Stop & Test-It Requests:** The turn-end prompt guard and assistant guidance now recognize direct pause, wait, stop, hold, and `"test it"` requests (both in chat messages such as `"Pause here"` and in interactive prompt selections), letting the assistant conclude cleanly without triggering another prompt card.

## [1.2.4] - 2026-12-25

### Fixed
- **Clean Wrap-Up & Skip Handling:** The automatic turn-end prompt guard now recognizes skipped and wrap-up prompt responses (such as `User Skipped`, `done for now`, `finish for now`, `stop`, and `finished`), allowing closing replies to end cleanly without reprompting.

## [1.2.3] - 2026-12-25

### Improved
- **Broader Turn-End Prompt Coverage:** Expanded the automatic turn-end prompt guard to catch any completed reply that omits clickable prompt cards, delivering consistent one-click follow-up choices across answers, explanations, and task summaries.
- **Streamlined Same-Turn Guidance:** Refined assistant instructions to pair visible prose and interactive prompt cards cleanly in the same turn for a clearer, more natural reading flow.
- **UTF-8 BOM Resilience:** Added automatic byte-order-mark handling so the turn-end guard reads inputs cleanly across Windows and cross-platform environments.

## [1.2.2] - 2026-12-23

### Improved
- **Strictly Read-Only Turn Guard:** Streamlined the turn-end prompt guard to run purely in memory with zero file writes, maintaining a minimal permission footprint and cleaner security reviews.

## [1.2.1] - 2026-12-21

### Improved
- **Smarter Prompt Guard Accuracy:** Refined turn-end detection to focus on real assistant prompts while cleanly ignoring quoted text, code examples, and neutral technical descriptions.
- **Expanded Turn Coverage:** Recognizes a wider range of completed research, search, and coordination steps so interactive follow-up cards appear reliably at the end of every workflow.

## [1.2.0] - 2026-12-13

### Added
- **Automatic Turn-End Prompt Guard:** Added a lifecycle safeguard that detects when a turn finishes with a question or completed work without displaying interactive prompt cards, automatically prompting the assistant to render clickable options right away.

### Improved
- **Clean Prose Transitions:** Refined assistant guidance so summary explanations conclude cleanly right before clickable prompt cards appear, keeping follow-up choices reliable at the end of every turn.

## [1.1.4] - 2026-12-06

### Improved
- **Context Before Every Prompt:** Ensures the assistant always displays its full answer, findings, or summary in chat before presenting interactive next-step prompt cards, giving you complete context before choosing an option.

## [1.1.3] - 2026-12-01

### Improved
- **Guaranteed Interactive Prompt Cards**: Strengthened turn-ending guidance so follow-up suggestions and confirmations always appear as clickable prompt cards directly in chat, delivering a seamless one-click workflow.
- **Unified Plugin Identity**: Standardized the plugin identifier across installation and configuration for cleaner Antigravity App integration.
- **Polished Documentation**: Refined interactive simulator wording in the overview for a clearer getting-started experience.

## [1.1.2] - 2026-11-27

### Improved
- **Automated Release Notes**: Updated the GitHub Actions release workflow to automatically extract and publish the matching `CHANGELOG.md` entry for each tagged release.
- **Streamlined Rules & Packaging**: Updated package metadata, rules, and repository guidelines for cleaner plugin distribution.

## [1.1.1] - 2026-11-17

### Added
- **1-Click npx CLI Installer (`bin/cli.js`)**: Added automated `npx` installer supporting both global (`~/.gemini/config/plugins/suggest-next-steps`) and per-project workspace installation (`.gemini/plugins/suggest-next-steps`).
- **Streamlined Documentation**: Rewrote `README.md` to be user-centric with 10-second setup instructions and clear workflow illustrations.

## [1.1.0] - 2026-11-17

### Added
- **Multi-Select Support**: `is_multi_select: true` enabled when options can be tackled concurrently.
- **Handling User Skip**: Explicit instruction that skipping indicates no further actions are desired, terminating the turn without re-prompting.

### Changed
- **Option Minimum**: Updated guideline to propose at least 2 options (formerly "1-3").
- **Fulfill First Mandate**: Enforced completing current work and user requests in full prior to presenting suggestions.
- **Context Summaries in Chat**: Required summarizing proposed steps and their purposes in response text before invoking the question tool.
- **Subagent Guard**: Restriced suggestion prompts exclusively to the primary root assistant; subagents must communicate via `send_message`.

## [1.0.0] - 2026-11-16

### Added
- Initial release of the `suggest-next-steps` plugin.
- Added always-on agent rule and reference skill for turn-ending suggestions.
