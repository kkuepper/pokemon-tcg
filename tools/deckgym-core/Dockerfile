# deckgym-core (AGPL-3.0) at a pinned commit, with search-player.patch applied.
# Built and used by rate-step-up-decks.mjs; see README.md.
# Both stages on the same Debian release: the binary needs the glibc it was built with.
FROM rust:1.100.1-slim-trixie AS build
ARG DECKGYM_COMMIT=ea78f223f9c40c06685022108a36553bf40440d2
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
RUN git clone -q https://github.com/bcollazo/deckgym-core /src && git -C /src checkout -q $DECKGYM_COMMIT
COPY search-player.patch /tmp/
WORKDIR /src
RUN git apply /tmp/search-player.patch \
  && cargo build --release --locked --bin deckgym --example matchups --example player_arena

FROM debian:trixie-slim
COPY --from=build /src/target/release/deckgym /src/target/release/examples/matchups /src/target/release/examples/player_arena /usr/local/bin/
COPY --from=build /src/example_decks /example_decks
COPY --from=build /src/database.json /database.json
USER nobody
CMD ["matchups", "--help"]
