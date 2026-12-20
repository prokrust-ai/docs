---
title: Connections and tables
description: See how a connection provides access, a table selects rows and columns, and a snapshot captures the data.
---

One connection can supply several tables. In the [UCI Retail example](/user/how-to/write-a-prediction-query/), the shop keeps customers, products, invoices and invoice lines in four Parquet files. Prokrust reads all four through one GitHub connection.

## What does each object decide?

| Question | Where to look | Retail example |
| --- | --- | --- |
| How can Prokrust read this kind of source? | The connector provider installed by the operator | The GitHub provider reads public files at a specific commit. |
| Which source can the workspace access? | A connection in the workspace | `uci-retail-github` lists the repository, commit and permitted files. |
| Which data should the table read? | The table’s source selector | The `invoice-lines` table selects the file that contains line items. |
| What does one row mean? | The table’s columns and primary key | One row represents one product on one invoice. Its `id` uniquely identifies that line. |

Two customers can buy the same product. Two lines can therefore have the same `product_id`. That column links each line to a product in the [graph](/user/concepts/graphs-and-snapshots/). It cannot identify the line itself.

## Which columns help the model?

The **physical type** describes how to store a value. The **semantic type** describes what the value means. For example, `product_id` and `quantity` are both integers. A higher product ID has no numeric significance. A higher quantity means the customer bought more units.

A **feature** is an input the model can learn from. You can enable `quantity` as a numerical feature. You can also calculate a value before Prokrust reads it. The retail export counts distinct products on each invoice and saves the count as `line_count`. The `invoices` table makes that value available when the invoice is complete.

[Connect a data source](/user/how-to/connect-a-data-source/) and [define the table](/user/create-a-table/). A ready table confirms the definition is published. [Build a snapshot](/user/how-to/build-a-snapshot/) to read and check the rows.
