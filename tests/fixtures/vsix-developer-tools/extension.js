// A real multi-file extension: every existing UI acceptance now crosses this loader.
const tools = require('./lib')
const inspect = require('./lib/module-proof')
exports.activate = context => {
  inspect.register(context)
  return tools.activate(context)
}
exports.deactivate = () => tools.deactivate()
