module.exports={apps:[
 {name:'nst-alerts-api',cwd:__dirname,script:'dist/api.js',instances:1,exec_mode:'fork',time:true,env:{NODE_ENV:'production'},max_memory_restart:'256M'},
 {name:'nst-alerts-worker',cwd:__dirname,script:'dist/worker.js',instances:1,exec_mode:'fork',time:true,env:{NODE_ENV:'production'},max_memory_restart:'384M',kill_timeout:40000}
]};
