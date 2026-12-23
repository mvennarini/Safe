# Administration

*[Leggi in italiano](../amministrazione.md)*

Safe has two different roles, which are often the same person but do not have to be:

- **Whoever runs the server**: has access to the machine, the data volume, the logs and the code. That is covered in [Installation](installazione.md), [Backup and restore](copie-e-ripristino.md) and [Updating](aggiornare.md).
- **Safe administrators**: accounts with the administrator role inside the app. This page is about them.

## The administrator role

The first account, created with the setup code, is an administrator. The others join as users and can be promoted.

An administrator sees the **Administration** section, with:

- the list of people: name, email, role, status (active or suspended), last seen;
- pending invites, with their expiry;
- the activity log for the whole server (last 200 events);
- the Safe version, the number of encrypted items and the size of the database.

From there they can invite people, reset passwords with the person present, grant or remove the administrator role, and suspend, reactivate and delete accounts.

Sensitive operations ask for a **recent confirmation**: the master password or a passkey within the last 5 minutes. This applies to: creating invites, changing roles, suspending or reactivating, deleting an account, starting a reset.

Safe prevents you from ending up without administrators: you cannot remove the role from, suspend or delete the last active administrator ("At least one other active administrator is needed."), and you cannot suspend or delete yourself. If there is only one administrator, it is a good idea to promote a second trusted one or to keep the recovery kit at hand.

## Invites

Administration, "Invite": write who it is for (only a label to recognize it, up to 80 characters), confirm, and Safe shows the link with its QR code.

- The link works **only once** and **expires after 7 days**.
- Invited people join with the user role.
- The invite also stops working if the person who created it is no longer an administrator or is suspended.
- Pending invites appear in the list and can be cancelled with "Cancel invite".
- After the `#`, the link contains the fingerprint of your key and of the recovery key: the server does not see it, and the invited person's app uses it to check that the server has not replaced either of them.

Hand it over in person or through an encrypted message: whoever has the link creates the account.

## Assisted password reset

If someone forgets their master password and has no recovery kit, an administrator can reset it. The person must be **present** (next to you or on a video call) with the phone that has their 2FA app.

1. Administration, the person, "Manage", "Reset". Confirm with your password or passkey.
2. The person types the 6-digit code they see in their app. If they lost their phone, open "They lost their phone" and type one of their backup codes.
3. The server checks the code and gives your app an encrypted box that contains the person's account key. Your app opens it with the **recovery key** and checks that it really belongs to that person.
4. The person chooses and types the new password on your device.
5. Safe also creates a **new secret key** and shows it as a QR code: scan it with the person's phone to sign them in. The sheet with the key can be downloaded or printed.

What changes for the person:

- their passkeys and backup codes are removed: they will have to create new ones;
- all their sessions are closed and their devices erase the local copy the next time they connect, **including changes not yet sent**;
- the 2FA app stays the same;
- at the next sign-in they see "Your password was reset by (name). If you were not there, change it now.", with "I was there".

From the app, a reset can only be done on an active account, and never on your own ("For your own password, use Settings."). After 5 wrong 2FA codes for that person, Safe makes you wait, with delays that double up to one hour. There are at most 10 minutes between the code and the new password, and the step only works in the session of the administrator who started it.

## The recovery key

The reset works because there is a recovery key pair, created at first startup:

- the public part is known to all devices, and its fingerprint travels in the invites;
- every person, when signing up, also locks their account key to the recovery key;
- the private part is locked separately for each administrator, with their public key. When you promote someone, your app locks it for them too;
- every administrator checks the fingerprint of the recovery key against the one remembered from the first day: if the server showed a different one, "The server's recovery key has changed. Tell the administrator." appears.

Consequences to be aware of:

- **Removing the administrator role does not change the recovery key.** The server deletes that person's copy, but if they kept it and one day also get hold of a copy of the database, they can open the accounts. Today the app has no way to replace the recovery key.
- Give the administrator role only to people you really trust: see the next section.

## What an administrator can and cannot do

**Can:**

- see people's names, emails, roles, status and last sign-in;
- see everyone's activity log, with IP addresses;
- invite, suspend, reactivate and delete accounts, and change roles;
- reset a person's password, with their 2FA code.

**Cannot, from the app:**

- read other people's passwords, item names or notes: they do not have the keys to their vaults;
- enter a shared vault they are not a member of, add themselves or add others: the signed log prevents it;
- see which vaults are hidden in travel mode, or whether someone has turned it on (it does not appear in the log);
- reset a password without the person's 2FA code (or a backup code): the server asks for it.

**The honest limit.** The 2FA code is required by the **server**, not by the math. An administrator who also controls the server has the recovery key (opening it with their own password) and the database: they can open anyone's account key without going through the code check. Even during a normal reset, for a few moments, the administrator's app holds the person's account key in memory. This is why the role should only go to people you really trust. See [Security](sicurezza.md).

## Suspending an account

"Suspend" immediately closes all of the person's sessions. Their devices erase the local copy the next time they connect, and new sign-ins are refused with "This account is suspended". The account stays, with its vaults and memberships: "Reactivate" brings it back, and the person signs in again with password, secret key and 2FA.

A device that stays offline does not receive the order to erase itself: it remains protected by the master password.

## Deleting an account

"Delete account" closes the sessions, deletes the person's Personal vault and removes them from shared vaults. Shared vaults stay with the other people; the remaining owners renew the key automatically (see [Sharing](condivisione.md)). If the person was the only owner of a vault shared with others, the vault stays readable and editable but can no longer be shared. This cannot be undone.

## Devices

Each person manages their own devices from Settings, Devices: for each one they see the type ("iPhone, Safari", "Mac, Chromium"), the last IP address and the last activity. "Disconnect" closes that session and makes the device erase its local copy as soon as it is back online. Devices that only need to sign in again (after a password change) are marked "needs to sign in again".

An administrator does not see other people's devices one by one. To cut off all of someone's devices (a stolen phone and a person who cannot be reached, for example), use suspension.

Sessions expire after 30 days without contacting the server, and in any case 90 days after sign-in. The server remembers closed sessions for two years, so a disconnected device that comes back online after months still knows it has to erase itself.

## Activity log

The log records what happens, with date, who, to whom, IP address and any detail. The events are:

| Event | When |
|---|---|
| First setup, Account created | Creation of the first account and of invited accounts |
| Sign-in (password or passkey), Sign-in refused, Wrong 2FA code | Sign-ins and failed attempts |
| Passkey added, Passkey removed | Passkey management |
| Password changed, Password reset by an administrator, Reset refused | Passwords |
| New recovery kit, Recovery kit used, New backup codes, 2FA app changed | Recovery factors |
| Device disconnected | Revocation of a session |
| Vault created, Vault deleted, Vault access given, Vault access removed, Vault key renewed | Sharing |
| `link_creato` | Creation of a link for someone who does not have Safe |
| Invite created, Role changed, Account suspended, Account reactivated, Account deleted | Administration |

- Administrators see the last 200 events for the whole server, in Administration.
- Each person sees the last 100 events that concern them, in Settings, Devices, Account activity: useful for noticing sign-ins they do not recognize.
- Travel mode is never logged, on purpose: anyone looking at the phone at a checkpoint would read it there.
- The log contains no passwords and no item contents. It contains names, IP addresses and, for invites, the label written by the person who invited.
- Safe does not delete old events on its own: the log grows with the database.

## When something goes wrong

| Situation | What to do |
|---|---|
| Someone forgot their password | Recovery kit, if they have one. Otherwise an assisted reset with their 2FA code |
| The only administrator forgot their password | The recovery kit printed at first startup, plus the 2FA code |
| Lost phone with the 2FA app | Sign in with a backup code, then Settings, "Change app" |
| Stolen device | Settings, Devices, "Disconnect": it erases the data as soon as it is back online. If the person cannot do it, an administrator suspends the account |
| Forgotten password and no 2FA code or backup code | A passkey that opens Safe on its own still lets you in: then create a new set of backup codes and change the password |
| Forgotten password, and no kit, no passkey that opens Safe, no 2FA or backup code | That person's data cannot be recovered. Nobody can do it |
