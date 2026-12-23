# Sharing

*[Leggi in italiano](../condivisione.md)*

In Safe you share by putting items in a **shared vault**: a container with its own key, which only its members can open. For people who do not have Safe there are time-limited links, described in [Everyday use](uso.md).

## People

Everyone with an account on the same Safe can see each other: name, email and public key. The list is in Shared, People. Suspended people do not appear among those you can share with.

Each person has a key pair created by their device at sign-up: a public part, which the server distributes, and a private part, which stays encrypted with their account key. Sharing with someone means locking the vault key with their public key.

## The safety number

The server distributes the public keys, so a tampered server could try to hand out a key of its own in place of someone's key. To notice this:

- The first time your Safe sees a person's key, it remembers it (in your encrypted profile).
- If the server later shows a different key, Safe warns you ("Anna's key has changed"), marks the person with "Key changed" and **blocks sharing** with them until you verify.
- The **safety number** is a fingerprint of the public key: 30 digits in 6 groups of 5. You find it in Shared, People, "Safety number". Ask the other person to read you theirs, in person or on the phone: if it matches the one you see, the key is theirs. Only then use "The numbers match, accept".

Between the person who invites and the invited person the key is already protected: the inviter's fingerprint travels in the invite link. Between two invited people, however, the first time they meet a malicious server could swap the keys without anyone noticing. This is why it is worth comparing safety numbers at least once with the people you share something important with.

## Creating a shared vault

Shared, "New vault": name, color, people and the role of each. Whoever creates the vault is its owner. The people added receive it as an offer.

You can also create a vault just for yourself: this is useful, for example, for travel mode, because the Personal vault cannot be hidden.

Limits: at most 100 vaults that you own, at most 200 people per vault, 20,000 items and 16 MB of encrypted data per vault, 64 MB in total per owner (attachments have separate space, see [Everyday use](uso.md)).

## Sharing a folder

The folder's menu (the three dots, or a right-click) has "Share": choose who with and which permission. The folder becomes a shared vault with the same name, and its items move there with the subfolders and attachments. Items from the folder that were in the trash stay yours. If you pick a vault you already have, the folder goes into it as a folder.

The people you add will also see the items you put there later. If the move is interrupted, for example because the network drops, press "Resume" in the same window: it continues from where it stopped. If you closed it, the items not moved yet are still in the original folder: share it again and pick the vault that was already created.

## Roles and permissions

| Can... | Owner | Can edit | Read only |
|---|---|---|---|
| See and copy items, see 2FA codes | Yes | Yes | Yes |
| Download attachments | Yes | Yes | Yes |
| Create, edit, move to trash, delete items | Yes | Yes | No |
| Upload and remove attachments | Yes | Yes | No |
| Move items into and out of the vault | Yes | Yes | No |
| Create links for people who do not have Safe (from the app) | Yes | Yes | No |
| Rename the vault and change its color | Yes | No | No |
| Add people, change roles, remove people | Yes | No | No |
| Delete the vault | Yes (with password confirmation) | No | No |
| Renew the key after someone leaves | Yes, automatically | No | No |
| Leave the vault | Yes, if another owner remains | Yes | Yes |

Other rules:

- An owner cannot change their own role. To step down: name another owner, then leave.
- The last owner cannot leave while there are other people ("Name another owner first.").
- The **Personal** vault always has a single member: it cannot be shared, deleted or hidden when traveling.
- A vault left without owners (for example because the owner's account was deleted) stays readable and editable by its members, but can no longer be shared: Safe points this out and suggests moving the items to another vault.

Roles and keys are not just a server rule: they are written in the signed log (below).

## Offers to accept

When someone adds you to a vault, "Anna wants to share "Home" with you." appears at the top of the app, with "Accept" and "Decline".

- Until you accept, the server does not send you the items and you do not trust that vault yet.
- When you accept, Safe verifies the whole chain of the signed log and remembers it: from then on it only accepts pages that continue it.
- If the signatures or the sender's key do not check out, the offer appears as not acceptable: you can only decline it.
- If another person has the same name as the one making the offer, Safe warns you to check the email.
- At most 50 pending offers per person: beyond that, whoever tries to add you gets "This person has too many pending shares."

## The signed log

Each vault has a **member log**: a chain of pages, each with the list of people (with the fingerprint of their public key and their role), the version and fingerprint of the vault key, and the fingerprint of the previous page. Each page is signed twice (ECDSA P-384 and ML-DSA-87) by someone who was an **owner in the previous page**.

The server stores the log but cannot write to it. Devices follow it page by page and reject:

- pages signed by someone who was not an owner;
- gaps, rollbacks or alternative histories of the chain;
- people removed without a new key;
- a vault key different from the one written in the log.

This way a tampered server cannot add a person, promote them, replace the key or bring an old version back into circulation. It can only deny service or hide updates. If it sends data that does not check out, the vault does not open, or stays at the device's last good copy, with a warning. The technical details are in [Encryption](crittografia.md).

## Removing a person and renewing the key

From Shared, opening the vault, an owner removes a person with the X next to their name. The same happens when a person leaves on their own or when an administrator deletes their account.

What happens:

1. **Right away**: the server stops sending them anything from that vault (items, attachments, notifications) and marks the vault as "to be renewed".
2. **As soon as possible**: an owner's app, at the next sync, creates a new key, re-encrypts all the items in a single operation and gives the new key only to the remaining people, using the public keys written in the signed log. You do not have to do anything: it happens on its own when an owner opens Safe online.
3. **In the meantime**: everyone can keep reading. The server, however, refuses new writes with the old key, because the person who left knows it too. Changes made by people who can edit stay queued on their devices, with the warning "Changes to "Home" will be sent once an owner has renewed the key.", and are sent on their own after the renewal. Deleting items is still possible.
4. **If the renewal fails**, owners see "The key of "Home" could not be renewed: people who left may still be able to read it."

What remains true afterwards:

- **What the person has already seen stays seen.** If they read a password, they may have copied it: change it on the site. Safe reminds you of this when you remove someone.
- **Attachments** are not re-encrypted: each has its own key, written in the item. The server no longer delivers them to the person who left, but if they had saved the keys and one day got a copy of the database, they could open them.

## Deleting or leaving a vault

Opening a vault from Shared:

- the owner sees "Delete": all items disappear for everyone, attachments included, and it cannot be undone. Password confirmation is required;
- the others see "Leave": they will no longer see the items in that vault.

## Sharing a single item

In an item's detail view, Share, "With Safe users":

1. Choose the people and the permission ("Can edit" or "Read only"), or a shared vault you already have.
2. Safe **moves** the item to a vault shared only with those people: if you already own one with exactly those people and that permission, it uses that one, otherwise it creates a new one named after the people.

Note: this is a move, not a copy. The item leaves its previous location; attachments follow it. To stop sharing it, move it back to the Personal vault (Move, or by changing its location while editing): whoever saw it has seen it anyway.

To send an item to someone who does not have Safe use "With a link": see [Everyday use](uso.md).

## Moving items between vaults

Moving an item to another vault creates a new item encrypted with the destination key and deletes the original one. You need write permission on both. Attachments are not re-encrypted: on the server they pass to the new item. Without attachments, moving also works offline.
