# Discord pull request messages

One message per pull request, posted by your own bot when the pull request is ready for review (opened ready, marked
ready or reopened). The same message then shows changes requested, approved, merged, closed or back to draft. A push
posts nothing, and editing a message pings nobody. Only reviews from people with write access count.

The messages alone leave the bot shown as offline. To show it online, also [keep it running](#show-the-bot-online).

## Set it up

1. In Discord's [Developer Portal](https://discord.com/developers/applications), choose **New Application**, then open
   **Bot**. Leave every privileged intent off. Choose **Reset Token** and copy the token. Paste it only into GitHub.
   To stop others adding the bot, set **Installation → Install Link** to None, then turn off **Bot → Public Bot**.
2. Invite it, with the Application ID from **General Information** in place of `APP_ID`. It asks for View Channel, Send
   Messages and Read Message History only:
   `https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot&permissions=68608`
   If the channel is private, add the bot to it with those three permissions.
3. In the GitHub repository, **Settings → Environments → New environment**, named `discord`. Under **Deployment
   branches and tags**, choose selected branches and add `main`. Then add these **environment secrets**:

   | Secret | Value |
   | --- | --- |
   | `DISCORD_BOT_TOKEN` | the token from step 1 |
   | `DISCORD_CHANNEL_ID` | the channel's ID |
   | `DISCORD_TAG` | who to tag, separated by spaces |

   For an ID, turn on **User Settings → Advanced → Developer Mode** in Discord, then right-click a channel, person or
   role and choose **Copy ID**. `DISCORD_TAG` takes `user:<id>` and `role:<id>`. Write `user:<id>:<GitHub login>` to
   skip that person on their own pull requests. A role must be mentionable, or the bot also needs that permission.

Without the token or the channel, the workflow passes and posts nothing.

If a run fails with "The channel lists no messages", give the bot **Read Message History** in that channel; without it
Discord returns an empty list instead of an error, and nothing is posted. If every message in the channel was deleted,
send any message there. Then run the failed job again.

## Show the bot online

Discord shows a bot online only while a program holds a connection to its gateway, so the GitHub workflow cannot do it.
`.github/scripts/discord-online.mjs` is that program. It asks for no intents, reads no messages and answers nothing.

On any machine that stays on and can reach Discord, with Node 22 or newer (or Bun) and a copy of that one file:

1. Give it the token from step 1 in the `DISCORD_BOT_TOKEN` environment variable. Use the host's own way of keeping a
   secret, never a file in the repository or an argument on the command line.
2. Run `node discord-online.mjs`. `Online` appears, and the bot shows online within a few seconds.
3. Have the host start it at boot, and start it again if it exits, after a wait of at least two minutes.

It reconnects by itself after a dropped connection, waiting longer after each failure, up to two minutes. It exits with
an error when Discord refuses the token, so a restart cannot help until the token is fixed. The wait between restarts
matters because the program counts its own tries only while it runs, and Discord resets the token of a bot that connects
more than 1000 times in a day. After a **Reset Token**, update both the GitHub secret and the host. Stopping it shows the bot offline
again, and changes nothing about the pull request messages.

## Turn off the old webhook

Do this after the bot has posted. In the repository, **Settings → Webhooks**, edit the `discord.com` webhook, choose
**Let me select individual events**, and clear **Pull requests**, **Pull request reviews**, **Pull request review
comments** and **Pull request review threads**.

## How it works

- `.github/workflows/discord-pr-event.yml` notices the change. It has no secret and no permission.
- `.github/workflows/discord-pr.yml` then runs `.github/scripts/discord-pr.mjs` from `main`, which reads the pull request
  back from GitHub and posts or edits. Nothing is written to the pull request: the bot finds its message again by the
  pull request's link, among the channel's last 500 messages.
- To use it in another repository, copy those three files and `discord-pr.test.mjs`, then do the setup there.
- A private repository on the free plan has no environments, so step 3 does not work there. Instead, add the same three
  names as **repository secrets** (**Settings → Secrets and variables → Actions**) and delete the `environment:` block
  from `discord-pr.yml`. Anyone who can push a branch there can then read them with a workflow of their own. To avoid
  that, use a separate bot with its own token for that repository, or a plan with environments (Pro or Team).

## Limits

- It starts working once it is on `main`. A pull request that was already ready then gets no message by itself.
- A pull request stacked on another branch gets none while its merge with that base lacks these workflow files.
- To get a message for either: make sure the branch or its base has `main` with these files (or retarget it to `main`),
  then **Convert to draft** and **Ready for review** again. A review alone never starts one.
- GitHub runs no pull request workflow while a branch conflicts with its base, so such a change is not seen.
- A first-time contributor's run waits for approval, and so does their message.

## Test

`node --test .github/scripts/discord-pr.test.mjs` runs the script against a local stand-in for GitHub and Discord, and
`node --test .github/scripts/discord-online.test.mjs` runs the online program against a stand-in connection and clock.
