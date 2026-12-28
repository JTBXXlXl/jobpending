const tools = { cards:'letter', interviews:'list', stories:'books', skills:'moon', followups:'calendar', data:'toolbox', plan:'calendar', habit:'add', mood:'user' }
export const moonToolIcons = Object.fromEntries(Object.entries(tools).map(([key, icon]) => [key, '/static/themes/moon/' + icon + '.png']))
