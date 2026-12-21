# Putting it live

## How it's set up

`fx.noladrift.com` is one GitHub Pages site, published from the `main` branch of the
[hub repository](https://github.com/SammiBabe666/unofficial-TE-FX-mic-hub). GitHub can't serve a second repository under that same
address, so the hub holds a finished copy of this app in its `ko-sample-forge/` folder. The source is only here.
No DNS changes, passwords or keys are involved.

```
this repository                                     hub repository
develop ──tests──▶ preview branch
main    ──tests──▶ dist branch + build-1.0.0 tag ──▶ you press the button ──▶ fx.noladrift.com/ko-sample-forge/
```

Nothing goes live by itself. Tests decide what may be packaged, and you decide when.

## Releasing a version

1. On `main`, the version in `package.json` is new and `CHANGELOG.md` has a section for it.
2. **Actions** tab here: *Check and package* has a green tick.
3. In the hub repository: **Actions → K.O. Sample Forge: put a version live → Run workflow**. Leave the box empty for the newest version. Press the green button.
4. It checks every file arrived unchanged, runs the hub's own tests, then publishes. Give it two or three minutes.
5. Open the tool and look at the version number at the bottom.

If *Check and package* is green but says "already packaged", the version number wasn't raised.

## Going back

Run the same button in the hub, and type the version you want, such as `1.0.0`. Every released version is kept as a `build-…` tag here. That's the whole rollback, and nobody's saved projects are affected.

To bring back the *source* of an old version, open `CHANGELOG.md`'s history here, find the commit, and use **Revert** on the commit that broke things.

## Trying changes first

Commit to the `develop` branch. Once its tests pass, the result goes on the `preview` branch. To see it at a web address, turn this on once:
**Settings → Pages → Deploy from a branch → `preview`, `/ (root)`**. It then appears at
`https://sammibabe666.github.io/ND-K.O.-Sample-forge-/`. Projects made there are separate from the live ones.

When you're happy, open a pull request from `develop` to `main` and merge it.

## When something's red

- **Unit tests**: the red step names the check, in words.
- **Build**: it says "BUILD STOPPED" and why. Usually a missing comma in a `.json` file or a missing changelog section.
- **Browser test**: the ✗ line says which feature broke.
- **The hub button**: nothing was published. The step says what didn't match.

GitHub also emails you when a run fails, if notifications are on.

## The hub side

The navigation entry and the announcement banner live in the hub repository. The banner's words, link and on/off switch are in the first lines of `hub/announcement.js` there.
