// The half in the window of Circus: starts the server of the graph while a tab needs it. All tabs share one server.
export default function startArchitecture({openServer, toChats}) {
  toChats({openServer: openServer && (run => openServer('graph', run))});
}
