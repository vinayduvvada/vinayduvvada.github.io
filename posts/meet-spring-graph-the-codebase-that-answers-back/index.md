# Meet spring-graph, the Codebase That Answers Back

![Meet spring-graph, the Codebase That Answers Back](./cover.svg)

The page comes in at 2 a.m. One endpoint is throwing errors in production, and the first question on the call is simple: what does this endpoint actually touch?

Nobody on the call can answer from memory. The controller is easy to find. After that it gets murky. Which service does it call? Does that service write to the orders table, or only read from it? Is the endpoint behind an admin role, or is it public? The engineer who built it left the team last year. So the incident call turns into a search party: grep in one terminal, IDE open in another, three people reading the same files out loud.

Most Spring developers have lived some version of this night. The code is not bad. The knowledge about the code is what went missing.

So here is a question worth answering honestly: in your current codebase, how long would it take you to trace one endpoint all the way to its table?

## Why the usual tools do not answer it

Grep is the first tool everyone reaches for, and it finds strings, not relationships. Search for `orders` and you get the table name, a variable, a log line, a test fixture, and forty comments. Somewhere in that wall of results is the answer, but grep cannot tell you which lines are connected to which.

The IDE helps more, until it stops. Call hierarchy follows method calls well, then hits an interface, a Spring Data repository with no implementation class, or a proxy, and the trail ends. The most important hop, from repository to entity to table, is exactly the one the IDE cannot show, because that mapping lives in annotations, not in calls.

Then there is the AI assistant. It reads a few files and gives you a confident answer. Sometimes the answer is right. Sometimes it names a table that does not exist, or misses the security rule that explains the 403s. During an incident, a guessed table name is worse than no answer, because the team acts on it.

What you want at 2 a.m. is not a guess. You want the same answer every time, with the chain of evidence behind it. The word for that is deterministic.

![Grep finds strings. A graph finds relationships.](./grep-vs-graph.svg)

## Spring already wrote the map down

Here is the thing I kept coming back to. A Spring Boot codebase already declares its own structure. `@RestController` says where requests enter. `@Service` and `@Repository` say how the layers connect. `@Entity` and `@Table` say which table a class maps to. `SecurityFilterChain` beans say which endpoints are public and which need a role. Flyway and Liquibase files say how the schema changed over time.

None of that needs a language model to interpret. It needs a parser.

So I built spring-graph: a small tool that parses a Spring Boot repo with tree-sitter, builds a knowledge graph of controllers, services, repositories, entities, beans, security rules, and migrations, and stores it locally in SQLite. No LLM calls. No network at runtime. No vector store. Same code in, same graph out, every time.

It is open source under Apache-2.0, published on PyPI, and it picked up about 121 downloads in its first week. Small numbers, but they told me other developers have had the same 2 a.m. night.

## The same question, answered in seconds

The repo ships a small synthetic bookstore app for tests, so I can show real output instead of a mockup. Scanning it takes one command:

```text
$ spring-graph scan tests/fixtures/demo-app
Scanned 15 files.
Nodes: 91, edges: 54
Endpoints: 5, entities: 4, tables: 4, beans: 3
Security rules: 3, migrations: 1
```

Now the incident question. What does `GET /api/orders` touch?

```text
$ spring-graph trace GET /api/orders
GET /api/orders -> OrderController.listOrders -> OrderService.findAll
  -> OrderRepository.findAll -> OrderRepository -> Order -> table orders
Tables: orders
```

That is the whole chain: endpoint, controller, service, repository, entity, table. Notice the hop from `OrderRepository` to `Order` to `table orders`. That is the annotation mapping grep and the IDE both miss, and it is usually the hop the incident call is stuck on.

![One endpoint traced to its table, with the security rule that guards it](./trace-diagram.svg)

The reverse question matters just as much when a table is the problem. Which endpoints touch the orders table?

```text
$ spring-graph ask "which endpoints touch table orders"
4 endpoint(s) touch table orders: GET /api/orders, POST /api/orders,
  GET /api/orders/search, GET /api/orders/{id}.
```

And the security question, the one behind half of all 403 incidents:

```text
$ spring-graph security
* /** -> authenticated
  GET /api/orders
  GET /api/orders/search
  GET /api/orders/{id}
* /api/public/** -> permitAll (public)
  GET /api/public/info
POST /api/orders/** -> hasRole('ADMIN')
  POST /api/orders
```

Every endpoint sits under the rule that guards it, so "is this endpoint public?" stops being a debate.

One detail I care about: security rules often live inside an if/else on the active profile, like actuator locked down in prod and open in dev. A naive parser sees two overlapping rules and reports a conflict that does not exist. Version 0.1.1 records the branch condition instead:

```text
* /actuator/** -> denyAll [prod only]
  GET /actuator/health
* /actuator/** -> permitAll (public) [not prod]
* /api-docs/** -> hasRole('ADMIN') [prod only]
  GET /api-docs/swagger-ui
```

At 2 a.m., that `[prod only]` label is the difference between chasing a real exposure and chasing a false alarm.

![Real trace output from spring-graph](./terminal-output.svg)

## Your coding agent gets the same facts

There is a second reader for this graph: your coding agent. Agents start every session from zero. They re-read files, re-derive the architecture, and guess at table names, which is how a confident wrong answer ends up in a pull request.

spring-graph ships an MCP server with ten tools, so Claude Code, Cursor, or any MCP client can query the graph directly: list endpoints, trace an endpoint, find which endpoints touch a table, check security rules. The agent still does the language understanding. It just stops guessing about the structure, because the facts are one tool call away.

```bash
spring-graph scan .
claude mcp add spring-graph -- spring-graph mcp
```

There is also an agent skill that teaches the workflow: scan first, then query, with a map from common questions to the right tool.

## The honest limits

This is static analysis, and it has edges you should know about before you trust it on call.

Call resolution is best effort. Calls through reflection, lambdas passed as arguments, and dynamic proxies are recorded as unresolved, never guessed. I would rather show you a gap than a confident wrong edge.

The graph is a static picture. It does not know which profile is active at runtime or which conditional beans actually loaded. The one exception is security rules, which record their branch condition, as you saw above.

Security matching uses the most specific matching rule, which approximates Spring's declaration order. In the usual setup, a narrow rule plus a catch-all, the result is the same. Liquibase YAML parsing covers the common changelog shapes and skips unusual constructs rather than misreading them.

And it is young. Version 0.1.1, one maintainer, a few downloads a day. If it misreads your codebase, I want the bug report more than I want the star.

## Try it on your repo

One command installs it:

```bash
pipx install spring-graph
cd your-spring-boot-app
spring-graph scan .
spring-graph trace GET /api/orders
```

Scan once, then ask as much as you like. The graph lives in `.springgraph/springgraph.db` inside your repo, and nothing leaves your machine.

Then tell me: what is the first question you would ask your codebase? Mine was the 2 a.m. one. I suspect yours is close.

## Links

- PyPI: https://pypi.org/project/spring-graph/
- GitHub: https://github.com/vinayduvvada/spring-graph
- Model Context Protocol: https://modelcontextprotocol.io/
- Spring Boot documentation: https://docs.spring.io/spring-boot/index.html
