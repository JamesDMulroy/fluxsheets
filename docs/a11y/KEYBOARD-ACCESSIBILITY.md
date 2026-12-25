# Keyboard Accessibility Guidelines for FluxSheets
=====================================

## Overview

FluxSheets is designed to be accessible to users with disabilities, including those who use assistive technologies or navigate with a keyboard. This document outlines the guidelines for ensuring that every interaction in FluxSheets is accessible via keyboard and follows the recommended focus order rules and skip-link patterns.

## Focus Order

FluxSheets follows the WAI-ARIA standard for focus order. The focus order is the order in which the focusable elements receive focus on the screen.

### General Principles

*   The focusable elements should be in a logical order that matches the visual order.
*   The focus should move from left to right and top to bottom.
*   The focus should not jump between different parts of the component.

### Keyboard Focus for Interactive Elements

*   Interactive elements such as buttons, links, and input fields should be focusable.
*   The focus should be visible to the user as a highlighted focus ring around the element.
*   The user should be able to move focus to the next focusable element using the keyboard.
*   The focus should not move on the element that the user is currently interacting with.

### Skip-Link Patterns

*   The skip-link pattern is used to skip over non-focusable elements, such as non-focusable text, images, and other non-interactive elements.
*   The skip-link should be a link that the user can click or press to skip over the non-focusable elements.
*   The skip-link should be clearly visible and distinguishable from other links.

### Examples

*   The `tab` key is used to move focus to the next element, and the `shift + tab` key is used to move focus to the previous element.
*   The `enter` key can be used to activate the focused element.
*   The `space` key can be used to activate the focused element when it is an checkbox or radio button.

### Code Examples

#### JavaScript

*   ```javascript
const element = document.querySelector('button'); // Select the element that you want to make focusable
element.setAttribute('tabindex', 0); // Set the element to be focusable

### Related Artifacts

*   For more information on accessibility guidelines, please refer to the WAI-ARIA guidelines.

Note: This document is a starting point and may need to be updated as the codebase evolves. Please review and update this document before and after any changes to the codebase.
