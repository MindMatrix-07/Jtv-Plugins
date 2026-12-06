# JTV Linear design

Reference: OpenDesignMD `linear-app`, selected from https://opendesignmd.com/api/designs.json.
Design specification: https://opendesignmd.com/designs/linear-app/DESIGN.md.

Adaptation: charcoal canvas and surfaces, lavender actions, fine borders, compact navigation, readable data tables, and generous document spacing. System sans-serif and monospace fallbacks avoid loading proprietary fonts or third-party font services. JTV retains its own identity and content. No source scripts or product assets are copied.

The shared presentation layer is `public/theme-linear.css`, loaded after the existing page styles. It covers the portal, admin, login, recovery, and policy pages. The portal header exposes Privacy Policy and Terms links without scrolling.

## Revert

The pre-redesign revision is `3582639381c7e846809d7e14254a547a8812b292`. The redesign is isolated in its own commit. Use `git revert <redesign-commit>` and push to deploy the previous appearance while preserving subsequent work. Do not reset the branch or database. Removing the shared theme stylesheet links and header policy navigation also restores the previous presentation.
