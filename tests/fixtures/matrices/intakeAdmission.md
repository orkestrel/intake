# Intake Admission

How `Intake.admit` resolves channel admissions, passthrough refusals, and teardown across lifecycle state, payload form, explicit declarations, and match outcomes, and how `foldSecurityText` preserves `0` false flags over benign inputs while exposing split-evasion patterns.

## Reading

- Each row matches flat subject fields `{ from, input, declared, matched }`.
- Blank condition cells impose no restriction; `|` matches any listed scalar.
- Every active row concludes `outcome`, `reason`, and `errorCode`.
- All active rows hold against today's `Intake` implementation with zero pairwise conflicts.

## Axes

| column    | part      | from                                                                                |
| --------- | --------- | ----------------------------------------------------------------------------------- |
| from      | condition | Gate lifecycle state before `admit` (`active` or `destroyed`)                       |
| input     | condition | Input value class (`text`, `binary`, or `invalid`)                                  |
| declared  | condition | Channel declaration mode (`none`, `contract`, `format`, `binary`, or `invalid`)     |
| matched   | condition | Channel match outcome (`unique`, `multiple`, `miss`, or `rejected`)                 |
| outcome   | outcome   | Returned admission disposition (`settled`, `enriched`, `passthrough`, or `throws`)  |
| reason    | outcome   | Passthrough reason (`accepted`, `unrecognized`, `ambiguous`, `refused`, or `error`) |
| errorCode | outcome   | Thrown `IntakeError.code` (`ok` or `DESTROYED`)                                     |

## Rules

| id                 | from      | input          | declared           | matched  | outcome     | reason       | errorCode | why                                                                                                         | state | today |
| ------------------ | --------- | -------------- | ------------------ | -------- | ----------- | ------------ | --------- | ----------------------------------------------------------------------------------------------------------- | ----- | ----- |
| intakeAdmission-1  | destroyed |                |                    |          | throws      | error        | DESTROYED | Calling `admit` on a destroyed gate always throws `DESTROYED` before inspecting input or options.           | holds |       |
| intakeAdmission-2  | active    | invalid        |                    |          | passthrough | refused      | ok        | An invalid input value on an active gate exits through passthrough as refused.                              | holds |       |
| intakeAdmission-3  | active    | text \| binary | invalid            |          | passthrough | refused      | ok        | An invalid declared option on an active text or binary input exits through passthrough as refused.          | holds |       |
| intakeAdmission-4  | active    | text           | contract \| format | unique   | settled     | accepted     | ok        | A unique match on an explicit contract or format declaration for text returns settled and accepted.         | holds |       |
| intakeAdmission-5  | active    | binary         | binary             | unique   | settled     | accepted     | ok        | A unique match on an explicit binary declaration for binary bytes returns settled and accepted.             | holds |       |
| intakeAdmission-6  | active    | text           | contract \| format | rejected | passthrough | refused      | ok        | A rejected explicit contract or format declaration on text returns passthrough with refused reason.         | holds |       |
| intakeAdmission-7  | active    | binary         | binary             | rejected | passthrough | refused      | ok        | A rejected explicit binary declaration on binary bytes returns passthrough with refused reason.             | holds |       |
| intakeAdmission-8  | active    | text \| binary | "none"             | unique   | enriched    | accepted     | ok        | With no declared channel (`"none"`), a unique match across active inputs returns enriched and accepted.     | holds |       |
| intakeAdmission-9  | active    | text \| binary | "none"             | multiple | passthrough | ambiguous    | ok        | With no declared channel (`"none"`), multiple matches across active inputs return passthrough as ambiguous. | holds |       |
| intakeAdmission-10 | active    | text \| binary | "none"             | miss     | passthrough | unrecognized | ok        | With no declared channel (`"none"`), a miss across active inputs returns passthrough as unrecognized.       | holds |       |
| intakeAdmission-11 | active    | text           | binary             | rejected | passthrough | refused      | ok        | Declaring binary on text is rejected and returns passthrough with refused reason.                           | holds |       |
| intakeAdmission-12 | active    | binary         | contract \| format | rejected | passthrough | refused      | ok        | Declaring contract or format on binary bytes is rejected and returns passthrough with refused reason.       | holds |       |
