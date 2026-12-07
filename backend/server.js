
require('dotenv').config();

const express = require('express');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./database');

const app = express();
const PORT = 3000;
const ESCOLA_PADRAO_ID = 1;

// =====================================================
// CONFIGURAÇÕES
// =====================================================

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET não configurado no arquivo .env');
}

app.use(cors());
app.use(express.json());

// =====================================================
// ROTA INICIAL
// =====================================================

app.get('/', (req, res) => {
  res.json({
    mensagem: 'API do Sistema de Carteirinha funcionando com sucesso!'
  });
});

// =====================================================
// MIDDLEWARE JWT
// =====================================================

function autenticarToken(req, res, next) {
  const autorizacao = req.headers.authorization;

  if (!autorizacao) {
    return res.status(401).json({
      erro: 'Token não informado.'
    });
  }

  const partes = autorizacao.split(' ');

  if (partes.length !== 2 || partes[0] !== 'Bearer') {
    return res.status(401).json({
      erro: 'Formato de token inválido.'
    });
  }

  jwt.verify(partes[1], process.env.JWT_SECRET, (erro, dados) => {
    if (erro) {
      return res.status(401).json({
        erro: 'Token inválido ou expirado.'
      });
    }

    req.usuario = dados;
    next();
  });
}

// =====================================================
// UC-002: LOGIN
// =====================================================

app.post('/auth/login', (req, res) => {
  const { email, senha } = req.body;

  if (
    typeof email !== 'string' ||
    typeof senha !== 'string' ||
    !email.trim() ||
    !senha
  ) {
    return res.status(400).json({
      erro: 'Informe o e-mail e a senha.'
    });
  }

  const emailFormatado = email.trim().toLowerCase();

  const sql = `
    SELECT
      id,
      nome,
      email,
      senha_hash,
      tipo_perfil,
      status
    FROM usuario
    WHERE email = ?
  `;

  db.query(sql, [emailFormatado], async (err, resultados) => {
    if (err) {
      console.error('Erro no login:', err);

      return res.status(500).json({
        erro: 'Erro ao realizar autenticação.'
      });
    }

    if (resultados.length === 0) {
      return res.status(401).json({
        erro: 'E-mail ou senha incorretos.'
      });
    }

    const usuario = resultados[0];

    if (usuario.status !== 'ativo') {
      return res.status(403).json({
        erro: 'Esta conta está inativa.'
      });
    }

    if (!['estudante', 'motorista'].includes(usuario.tipo_perfil)) {
      return res.status(403).json({
        erro: 'Perfil de usuário inválido.'
      });
    }

    try {
      const senhaCorreta = await bcrypt.compare(
        senha,
        usuario.senha_hash || ''
      );

      if (!senhaCorreta) {
        return res.status(401).json({
          erro: 'E-mail ou senha incorretos.'
        });
      }

      const token = jwt.sign(
        {
          id: usuario.id,
          perfil: usuario.tipo_perfil
        },
        process.env.JWT_SECRET,
        {
          expiresIn: '4h'
        }
      );

      return res.json({
        mensagem: 'Login realizado com sucesso!',
        token,
        usuario: {
          id: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
          perfil: usuario.tipo_perfil
        }
      });

    } catch (erro) {
      console.error('Erro na autenticação:', erro);

      return res.status(500).json({
        erro: 'Erro interno ao realizar login.'
      });
    }
  });
});

// =====================================================
// UC-003: CONSULTAR CARTEIRINHA DIGITAL
// =====================================================

app.get('/minha-carteirinha', autenticarToken, (req, res) => {
  if (req.usuario.perfil !== 'estudante') {
    return res.status(403).json({
      erro: 'Acesso permitido somente para estudantes.'
    });
  }

  const sql = `
    SELECT
      u.nome,
      u.email,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola,
      c.codigo_qr,
      c.data_emissao,
      c.validade,
      c.status AS status_carteirinha
    FROM estudante e
    INNER JOIN usuario u
      ON e.usuario_id = u.id
    INNER JOIN escola es
      ON e.escola_id = es.id
    INNER JOIN carteirinha c
      ON c.estudante_id = e.id
    WHERE u.id = ?
    LIMIT 1
  `;

  db.query(sql, [req.usuario.id], (err, resultados) => {
    if (err) {
      console.error('Erro ao consultar carteirinha:', err);

      return res.status(500).json({
        erro: 'Erro ao consultar carteirinha.'
      });
    }

    if (resultados.length === 0) {
      return res.status(404).json({
        erro: 'Carteirinha não encontrada.'
      });
    }

    const carteirinha = resultados[0];

    if (carteirinha.status_carteirinha !== 'ativa') {
      return res.status(403).json({
        erro: 'Esta carteirinha está inativa.'
      });
    }

    if (
      carteirinha.validade &&
      new Date(carteirinha.validade) < new Date()
    ) {
      return res.status(403).json({
        erro: 'Esta carteirinha está vencida.'
      });
    }

    return res.json(carteirinha);
  });
});

// =====================================================
// UC-005: VALIDAR CARTEIRINHA PELO MOTORISTA
// =====================================================

app.post('/validar-carteirinha', autenticarToken, (req, res) => {
  if (req.usuario.perfil !== 'motorista') {
    return res.status(403).json({
      erro: 'Apenas motoristas podem validar carteirinhas.'
    });
  }

  const codigo = req.body.codigo;

  if (typeof codigo !== 'string' || !codigo.trim()) {
    return res.status(400).json({
      erro: 'Informe o código da carteirinha.'
    });
  }

  const sql = `
    SELECT
      u.nome,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola,
      c.codigo_qr,
      c.status AS status_carteirinha,
      c.validade
    FROM carteirinha c
    INNER JOIN estudante e
      ON c.estudante_id = e.id
    INNER JOIN usuario u
      ON e.usuario_id = u.id
    INNER JOIN escola es
      ON e.escola_id = es.id
    WHERE c.codigo_qr = ?
      AND c.status = 'ativa'
      AND u.status = 'ativo'
    LIMIT 1
  `;

  db.query(sql, [codigo.trim()], (err, resultados) => {
    if (err) {
      console.error('Erro ao validar carteirinha:', err);

      return res.status(500).json({
        erro: 'Erro ao validar carteirinha.'
      });
    }

    if (resultados.length === 0) {
      return res.status(404).json({
        valido: false,
        mensagem: 'Carteirinha inválida ou estudante inativo.'
      });
    }

    const estudante = resultados[0];

    if (
      estudante.validade &&
      new Date(estudante.validade) < new Date()
    ) {
      return res.status(403).json({
        valido: false,
        mensagem: 'Carteirinha vencida.'
      });
    }

    return res.json({
      valido: true,
      mensagem: 'Carteirinha válida!',
      estudante
    });
  });
});

// =====================================================
// CRUD DE ESTUDANTES
// =====================================================

// READ: LISTAR ESTUDANTES

app.get('/estudantes', (req, res) => {
  const sql = `
    SELECT
      e.id,
      u.nome,
      u.email,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola
    FROM estudante e
    INNER JOIN usuario u
      ON e.usuario_id = u.id
    INNER JOIN escola es
      ON e.escola_id = es.id
  `;

  db.query(sql, (err, resultados) => {
    if (err) {
      console.error('Erro ao consultar estudantes:', err);

      return res.status(500).json({
        erro: 'Erro ao consultar estudantes.'
      });
    }

    res.json(resultados);
  });
});

// CREATE: CADASTRAR ESTUDANTE E CARTEIRINHA

app.post('/estudantes', (req, res) => {
  const {
    nome,
    email,
    senha,
    matricula,
    turma,
    turno
  } = req.body;

  if (
    !nome || !email || !senha ||
    !matricula || !turma || !turno
  ) {
    return res.status(400).json({
      erro: 'Preencha todos os campos.'
    });
  }

  if (
    typeof nome !== 'string' ||
    typeof email !== 'string' ||
    typeof senha !== 'string' ||
    typeof matricula !== 'string' ||
    typeof turma !== 'string' ||
    typeof turno !== 'string'
  ) {
    return res.status(400).json({
      erro: 'Os dados informados são inválidos.'
    });
  }

  const dados = {
    nome: nome.trim(),
    email: email.trim().toLowerCase(),
    matricula: matricula.trim(),
    turma: turma.trim(),
    turno: turno.trim()
  };

  if (
    !dados.nome ||
    !dados.email ||
    !dados.matricula ||
    !dados.turma
  ) {
    return res.status(400).json({
      erro: 'Preencha os campos corretamente.'
    });
  }

  if (
    dados.nome.length > 100 ||
    dados.email.length > 100 ||
    dados.turma.length > 10 ||
    dados.matricula.length > 200
  ) {
    return res.status(400).json({
      erro: 'Um ou mais campos ultrapassaram o limite permitido.'
    });
  }

  if (senha.length < 8) {
    return res.status(400).json({
      erro: 'A senha precisa ter pelo menos 8 caracteres.'
    });
  }

  if (!['Matutino', 'Vespertino', 'Noturno'].includes(dados.turno)) {
    return res.status(400).json({
      erro: 'Turno inválido.'
    });
  }

  // Verificar e-mail e matrícula duplicados
  const sqlVerificar = `
    SELECT
      u.id AS usuario_id,
      e.id AS estudante_id
    FROM usuario u
    LEFT JOIN estudante e
      ON e.usuario_id = u.id
    WHERE u.email = ?
       OR e.matricula = ?
  `;

  db.query(
    sqlVerificar,
    [dados.email, dados.matricula],
    (err, resultados) => {
      if (err) {
        console.error('Erro ao verificar cadastro:', err);

        return res.status(500).json({
          erro: 'Erro ao verificar cadastro.'
        });
      }

      if (resultados.some(r => r.usuario_id && r.estudante_id)) {
        return res.status(409).json({
          erro: 'E-mail ou matrícula já cadastrados.'
        });
      }

      if (resultados.some(r => r.usuario_id)) {
        return res.status(409).json({
          erro: 'Este e-mail já está cadastrado.'
        });
      }

      if (resultados.some(r => r.estudante_id)) {
        return res.status(409).json({
          erro: 'Esta matrícula já está cadastrada.'
        });
      }

      // Verificar escola padrão
      db.query(
        'SELECT id FROM escola WHERE id = ?',
        [ESCOLA_PADRAO_ID],
        (errEscola, escolas) => {
          if (errEscola) {
            console.error('Erro ao consultar escola:', errEscola);

            return res.status(500).json({
              erro: 'Erro ao consultar escola.'
            });
          }

          if (escolas.length === 0) {
            return res.status(400).json({
              erro: 'A escola padrão não foi encontrada.'
            });
          }

          // Gerar hash da senha
          bcrypt.hash(senha, 10, (errHash, senhaHash) => {
            if (errHash) {
              console.error('Erro ao proteger senha:', errHash);

              return res.status(500).json({
                erro: 'Erro ao processar senha.'
              });
            }

            // Iniciar transação
            db.beginTransaction(errTransacao => {
              if (errTransacao) {
                console.error('Erro na transação:', errTransacao);

                return res.status(500).json({
                  erro: 'Não foi possível iniciar o cadastro.'
                });
              }

              const sqlUsuario = `
                INSERT INTO usuario
                (nome, email, senha_hash, tipo_perfil, status)
                VALUES (?, ?, ?, 'estudante', 'ativo')
              `;

              db.query(
                sqlUsuario,
                [dados.nome, dados.email, senhaHash],
                (errUsuario, resultadoUsuario) => {
                  if (errUsuario) {
                    return db.rollback(() => {
                      console.error('Erro ao cadastrar usuário:', errUsuario);

                      res.status(500).json({
                        erro: 'Erro ao cadastrar usuário.'
                      });
                    });
                  }

                  const sqlEstudante = `
                    INSERT INTO estudante
                    (usuario_id, matricula, escola_id, turma, turno)
                    VALUES (?, ?, ?, ?, ?)
                  `;

                  db.query(
                    sqlEstudante,
                    [
                      resultadoUsuario.insertId,
                      dados.matricula,
                      ESCOLA_PADRAO_ID,
                      dados.turma,
                      dados.turno
                    ],
                    (errEstudante, resultadoEstudante) => {
                      if (errEstudante) {
                        return db.rollback(() => {
                          console.error('Erro ao cadastrar estudante:', errEstudante);

                          res.status(500).json({
                            erro: 'Erro ao cadastrar estudante.'
                          });
                        });
                      }

                      // Gerar código QR único e permanente
                      const codigoQr = crypto.randomUUID();

                      const sqlCarteirinha = `
                        INSERT INTO carteirinha
                        (estudante_id, data_emissao, validade, status, codigo_qr)
                        VALUES (?, CURDATE(), NULL, 'ativa', ?)
                      `;

                      db.query(
                        sqlCarteirinha,
                        [resultadoEstudante.insertId, codigoQr],
                        (errCarteirinha) => {
                          if (errCarteirinha) {
                            return db.rollback(() => {
                              console.error('Erro ao gerar carteirinha:', errCarteirinha);

                              res.status(500).json({
                                erro: 'Erro ao gerar carteirinha.'
                              });
                            });
                          }

                          // Confirmar todas as operações
                          db.commit(errCommit => {
                            if (errCommit) {
                              return db.rollback(() => {
                                console.error('Erro ao finalizar cadastro:', errCommit);

                                res.status(500).json({
                                  erro: 'Erro ao finalizar cadastro.'
                                });
                              });
                            }

                            res.status(201).json({
                              mensagem: 'Cadastro e carteirinha realizados com sucesso!',
                              id: resultadoEstudante.insertId
                            });
                          });
                        }
                      );
                    }
                  );
                }
              );
            });
          });
        }
      );
    }
  );
});

// UPDATE: ATUALIZAR TURMA E TURNO

app.put('/estudantes/:id', (req, res) => {
  const { id } = req.params;
  const { turma, turno } = req.body;

  if (!/^\d+$/.test(id) || !turma || !turno) {
    return res.status(400).json({
      erro: 'Informe um ID válido, a turma e o turno.'
    });
  }

  if (
    typeof turma !== 'string' ||
    !['Matutino', 'Vespertino', 'Noturno'].includes(turno)
  ) {
    return res.status(400).json({
      erro: 'Dados de atualização inválidos.'
    });
  }

  const sql = `
    UPDATE estudante
    SET turma = ?, turno = ?
    WHERE id = ?
  `;

  db.query(
    sql,
    [turma.trim(), turno, id],
    (err, resultado) => {
      if (err) {
        console.error('Erro ao atualizar estudante:', err);

        return res.status(500).json({
          erro: 'Erro ao atualizar estudante.'
        });
      }

      if (resultado.affectedRows === 0) {
        return db.query(
          'SELECT id FROM estudante WHERE id = ?',
          [id],
          (errBusca, estudantes) => {
            if (errBusca) {
              return res.status(500).json({
                erro: 'Erro ao verificar estudante.'
              });
            }

            if (estudantes.length === 0) {
              return res.status(404).json({
                erro: 'Estudante não encontrado.'
              });
            }

            return res.json({
              mensagem: 'Nenhuma alteração necessária.'
            });
          }
        );
      }

      res.json({
        mensagem: 'Estudante atualizado com sucesso!'
      });
    }
  );
});

// DELETE: EXCLUIR ESTUDANTE E SUA CARTEIRINHA

app.delete('/estudantes/:id', (req, res) => {
  const { id } = req.params;

  if (!/^\d+$/.test(id)) {
    return res.status(400).json({
      erro: 'ID inválido.'
    });
  }

  db.beginTransaction(errTransacao => {
    if (errTransacao) {
      return res.status(500).json({
        erro: 'Não foi possível iniciar a exclusão.'
      });
    }

    // Localizar o usuário vinculado ao estudante
    db.query(
      'SELECT usuario_id FROM estudante WHERE id = ?',
      [id],
      (errBusca, estudantes) => {
        if (errBusca || estudantes.length === 0) {
          return db.rollback(() => {
            if (errBusca) {
              console.error(errBusca);
            }

            res.status(errBusca ? 500 : 404).json({
              erro: errBusca
                ? 'Erro ao localizar estudante.'
                : 'Estudante não encontrado.'
            });
          });
        }

        const usuarioId = estudantes[0].usuario_id;

        // Excluir carteirinha
        db.query(
          'DELETE FROM carteirinha WHERE estudante_id = ?',
          [id],
          errCarteirinha => {
            if (errCarteirinha) {
              return db.rollback(() => {
                console.error(errCarteirinha);

                res.status(500).json({
                  erro: 'Erro ao excluir carteirinha.'
                });
              });
            }

            // Excluir estudante
            db.query(
              'DELETE FROM estudante WHERE id = ?',
              [id],
              errEstudante => {
                if (errEstudante) {
                  return db.rollback(() => {
                    console.error(errEstudante);

                    res.status(500).json({
                      erro: 'Erro ao excluir estudante.'
                    });
                  });
                }

                // Excluir usuário vinculado
                db.query(
                  'DELETE FROM usuario WHERE id = ?',
                  [usuarioId],
                  errUsuario => {
                    if (errUsuario) {
                      return db.rollback(() => {
                        console.error(errUsuario);

                        res.status(500).json({
                          erro: 'Erro ao excluir usuário.'
                        });
                      });
                    }

                    db.commit(errCommit => {
                      if (errCommit) {
                        return db.rollback(() => {
                          res.status(500).json({
                            erro: 'Erro ao finalizar exclusão.'
                          });
                        });
                      }

                      res.json({
                        mensagem: 'Estudante e carteirinha removidos com sucesso!'
                      });
                    });
                  }
                );
              }
            );
          }
        );
      }
    );
  });
});

// =====================================================
// INICIALIZAÇÃO DO SERVIDOR
// =====================================================

app.listen(PORT, () => {
  console.log('======================================');
  console.log('SISTEMA DE CARTEIRINHA ESCOLAR DIGITAL');
  console.log(`Servidor rodando em http://localhost:${PORT}`);
  console.log('======================================');

  db.query('SELECT 1', err => {
    if (err) {
      console.error('Erro ao conectar ao banco:', err);
    } else {
      console.log('Banco de dados conectado!');
    }
  });
});
