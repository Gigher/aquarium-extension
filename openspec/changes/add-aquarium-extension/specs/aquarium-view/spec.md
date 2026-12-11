# Spec Delta

## Purpose

Defines the in-editor aquarium experience: how the tank is opened, rendered, and controlled inside VS Code, including the animated scene, HUD, fish details, adoption UI, commands, status bar presence, and motion accessibility.

## ADDED Requirements

### Requirement: Aquarium view and Activity Bar entry

The extension SHALL contribute a dedicated Aquarium Activity Bar container with an aquarium icon and a view that hosts the tank. Selecting the entry SHALL reveal the aquarium. An **Open Aquarium** command SHALL also reveal or focus the view, and hiding then reopening the view during the same session SHALL NOT reset the tank.

#### Scenario: Opening from the Activity Bar

- **WHEN** the user selects the Aquarium Activity Bar entry
- **THEN** the aquarium view is revealed and the tank starts rendering

#### Scenario: Opening with the command

- **WHEN** the user runs the Open Aquarium command
- **THEN** the aquarium view is revealed or focused without resetting its state

### Requirement: Animated aquarium scene

While the view is visible, it SHALL render a continuously animated underwater scene containing swimming fish, sinking food when present, rising bubbles, swaying algae, light rays, and sand. Fish SHALL be visually distinguishable by species and growth stage. While the view is hidden, animation SHALL be suspended and the current state SHALL be preserved.

#### Scenario: Visible tank animation

- **WHEN** the aquarium view is visible
- **THEN** fish move through the water and ambient elements such as bubbles and algae continue to animate

#### Scenario: Species and stage differences

- **WHEN** fish of different species or growth stages are present
- **THEN** each fish is rendered with a distinct silhouette, palette, and size matching its identity

#### Scenario: View becomes hidden

- **WHEN** the user hides the aquarium view
- **THEN** rendering stops and reopening the view resumes from the same tank state

### Requirement: Feeding interaction

The user SHALL be able to feed fish by clicking on the water or by activating a visible **Feed** control. Clicking the water SHALL drop food at that location; the Feed control SHALL release a small portion of food into the tank. Fish that are not full SHALL swim toward food and consume it, with visible eating feedback. The **Feed Fish** command SHALL open the view if needed and release food.

#### Scenario: Clicking the water

- **WHEN** the user clicks a point inside the tank
- **THEN** food appears at that point and sinks

#### Scenario: Fish eats

- **WHEN** a non-full fish reaches a food item
- **THEN** the food disappears and a visible eating reaction is shown

#### Scenario: Feeding from the command palette

- **WHEN** the user runs Feed Fish while the aquarium is hidden
- **THEN** the aquarium opens and food is released into the tank

### Requirement: Tank HUD

The aquarium view SHALL show a compact HUD with the current pearl balance, the number of fish relative to tank capacity, and controls for feeding and adopting. HUD values SHALL update without reloading the view when pearls, fish, or hunger state change.

#### Scenario: Pearl balance changes

- **WHEN** a fish produces a pearl
- **THEN** the pearl counter in the HUD increases and indicates the gain

#### Scenario: Tank reaches capacity

- **WHEN** the number of fish equals the tank capacity
- **THEN** the HUD shows the tank as full and adoption is unavailable

### Requirement: Fish details

Selecting a fish SHALL open a details card showing its name, species, growth stage, hunger, and growth progress. The card SHALL update while open as the fish's state changes, and SHALL close when the user dismisses it or selects outside the card.

#### Scenario: Inspecting a fish

- **WHEN** the user selects a fish in the tank
- **THEN** the details card opens with that fish's current name, species, stage, hunger, and growth

#### Scenario: Live values in details

- **WHEN** the selected fish eats or its hunger changes
- **THEN** the open details card reflects the updated values

#### Scenario: Dismissing details

- **WHEN** the user closes the card or clicks outside it
- **THEN** the card disappears without changing the tank

### Requirement: Fish adoption interface

The adoption control SHALL open a picker showing available species and color variants, the current pearl cost, and the current pearl balance. The picker SHALL allow adoption only when the tank has capacity and the balance covers the cost, and SHALL explain why adoption is unavailable otherwise. A successful adoption SHALL deduct the cost and visibly introduce the new fish; canceling SHALL change nothing.

#### Scenario: Successful adoption from the picker

- **WHEN** the user selects a species and confirms adoption with enough pearls and free capacity
- **THEN** the pearls are deducted and the new fish enters the tank with a visible introduction

#### Scenario: Adoption blocked by tank capacity

- **WHEN** the tank is full
- **THEN** the picker explains the tank is full and does not allow confirmation

#### Scenario: Adoption blocked by pearl balance

- **WHEN** the balance is below the current cost
- **THEN** the picker explains the shortfall and does not allow confirmation

#### Scenario: Canceling adoption

- **WHEN** the user closes the picker without confirming
- **THEN** no fish is added and no pearls are spent

### Requirement: Aquarium commands

The extension SHALL contribute **Open Aquarium**, **Feed Fish**, **Adopt Fish**, and **Reset Tank** commands to the Command Palette. Feed and Adopt SHALL reveal the view before acting. Reset Tank SHALL ask for confirmation, SHALL reset the tank only when confirmed, and SHALL leave it unchanged when canceled.

#### Scenario: Adopting from the Command Palette

- **WHEN** the user runs Adopt Fish while the aquarium is hidden
- **THEN** the aquarium is revealed with the adoption picker open

#### Scenario: Confirmed reset

- **WHEN** the user runs Reset Tank and confirms
- **THEN** the tank returns to the starter aquarium and the view reflects the reset

#### Scenario: Canceled reset

- **WHEN** the user runs Reset Tank and dismisses the confirmation
- **THEN** the tank and its saved progress remain unchanged

### Requirement: Status bar indicator

The extension SHALL provide a status bar indicator summarizing the tank, including the number of fish and a warning when any fish are hungry. Activating the indicator SHALL reveal the aquarium view. The indicator SHALL update when fish are adopted, when hunger crosses the hungry threshold, and when hungry fish are fed.

#### Scenario: A fish becomes hungry

- **WHEN** any fish's hunger falls below the hungry threshold
- **THEN** the status bar indicator shows a hungry warning and the hungry fish count

#### Scenario: Hungry fish is fed

- **WHEN** the last hungry fish rises above the hungry threshold
- **THEN** the status bar indicator returns to its normal state

#### Scenario: Activating the indicator

- **WHEN** the user clicks the status bar indicator
- **THEN** the aquarium view is revealed

### Requirement: Motion accessibility

All interactive controls SHALL be keyboard-focusable and have accessible labels. The view SHALL respect the user's reduced-motion preference by reducing non-essential ambient animation while keeping fish movement, feeding feedback, and controls usable.

#### Scenario: Keyboard operation

- **WHEN** the user navigates the aquarium view with the keyboard
- **THEN** they can reach and activate the feed and adoption controls

#### Scenario: Reduced motion enabled

- **WHEN** the user prefers reduced motion
- **THEN** ambient effects such as light rays and bubbles are reduced or static while care interactions remain available

### Requirement: First-run guidance

On the first run, the view SHALL display a short hint explaining how to feed the fish. The hint SHALL disappear after the first feeding or adoption, and SHALL NOT return in later sessions.

#### Scenario: First-run hint

- **WHEN** the aquarium opens for the first time
- **THEN** a hint about feeding is visible in the tank

#### Scenario: Hint is dismissed permanently

- **WHEN** the user feeds the fish for the first time
- **THEN** the hint disappears and does not appear after restarting VS Code

### Requirement: Responsive layout

The aquarium SHALL remain usable in a narrow sidebar and when the view is resized. Essential HUD controls SHALL remain visible and reachable without horizontal scrolling, and the tank scene SHALL adapt to the available dimensions.

#### Scenario: Narrow view

- **WHEN** the aquarium view is narrowed to a typical sidebar width
- **THEN** the HUD, fish, and essential controls remain visible and usable without horizontal scrolling

#### Scenario: View is resized

- **WHEN** the user changes the view height or width
- **THEN** the tank redraws to fit the new dimensions without losing fish or resetting state
