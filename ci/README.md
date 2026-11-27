# CI workflows (waiting for a `workflow` token scope)

The GitHub token used to build this repo cannot push `.github/workflows/*` because it lacks the `workflow` scope.
To turn on CI, run these commands once:

```bash
gh auth refresh -s workflow
mkdir -p .github/workflows && git mv ci/github-workflows/*.yml .github/workflows/
git commit -m "Enable CI workflows" && git push
```

- `pages.yml` builds `web/` with `NEXT_PUBLIC_BASE_PATH=/parallax-reactive` and deploys it to GitHub Pages.
- `contracts.yml` runs `forge test`.

Until then, the site is published from the `gh-pages` branch with `scripts/publish-pages.sh`, which runs the same build.
