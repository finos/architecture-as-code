---
id: relationships
title: Relationships
sidebar_label: Relationships
---

# Relationships

## Connect two nodes

Drag from a connection point on one node to a connection point on another. To move an end of a line, drag it to another connection point.

A line goes the way you drag it. A line with no saved points takes the two that face each other, and follows its nodes. The canvas saves points only when you choose others.

An `interacts` relationship has a line to each target. When you move the actor end of one line, all its lines move. You cannot move an end so that a node is a target two times, or is both the actor and a target.

## Relationship types

A new line from an `actor` node is an `interacts` [relationship](../core-concepts/relationships.md). All other new lines are `connects`. Select a line to change its type. A node cannot have an `interacts` with itself.

The canvas asks before it does these:

| Case | Choice |
| --- | --- |
| A line goes to an `actor` from another node | Swap the ends, so that the actor is the `actor` of an `interacts` |
| The actor already has an `interacts` | Add the target to it, or keep a separate relationship. The values of the existing relationship are kept, and the canvas names those that are lost. It does not offer a relationship with no `unique-id`. |
| A `connects` with interfaces changes to `interacts` | Remove the interfaces from the relationship, or cancel. The nodes keep their interfaces. |

When you change one line of an `interacts` to `connects`, only that line changes. It gets a new `unique-id` if other lines remain, and it keeps the other fields of the relationship.

When the canvas swaps the ends of a line, it also reverses the `direction` of the flow transitions that use the relationship.

For `deployed-in` and `composed-of`, see [Containers](nodes-and-containers.md#containers).

## Properties

| Field | Notes |
| --- | --- |
| Relationship Type | `connects` or `interacts` |
| Source interfaces, Destination interfaces | The interfaces of each node that a `connects` uses |
| Protocol | The list comes from the CALM release in `$schema`. CALM 1.4 has no protocol on a relationship: put it on an interface, or in the description of an `interacts` relationship. |
| Description | Free text |

## Appearance

| Field | Choices |
| --- | --- |
| Direction | Source to target, target to source, no arrows |
| Line Style | Solid, dashed, dotted |
| Routing | Curve, elbow, straight |
